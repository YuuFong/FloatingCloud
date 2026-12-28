// Uses TaskbarLyrics.Core v1.7.4's resolution coordinator and Lyricify sources.
// Netease song IDs go directly to TBL's Netease source; local files use its provider.
using System.Text;

using System.Diagnostics;
using System.Text.Json;
using TaskbarLyrics.Core.Abstractions;
using TaskbarLyrics.Core.Models;
using TaskbarLyrics.Core.Services;

record Request(string TrackKey, string Title, string Artist, string Album, double DurationMs,
    string Mode = "online-first", string[]? LocalFolders = null, bool OfflineHint = false,
    long NcmId = 0, bool ChorusEnabled = false, bool ChorusOnly = false,
    bool ForceRefresh = false, bool PreferNetease = false);
record ChorusSegment(double startMs, double endMs);
record WordResult(string text, double start, double duration);
record LineResult(double time, double duration, string text, string translation, WordResult[] words, string kind);
record Response(string trackKey, string provider, string kind, bool pureMusic, LineResult[] lines,
    string? error, ChorusSegment[]? chorus = null,bool provisional=false,string policy="ncm-word-v3");

static partial class Program
{
    private static readonly HttpClient ChorusClient = new();
    // This optional NetEase endpoint returns explicit start/end milliseconds.
    // Never infer an end from a single marker or query on the NCM UI thread.
    static async Task<ChorusSegment[]> LookupChorus(Request q, CancellationToken token)
    {
        if(!q.ChorusEnabled || q.NcmId<=0 || q.DurationMs<=0 || q.OfflineHint ||
            q.Mode=="local-only")return [];
        try {
            var ids=Uri.EscapeDataString($"[{q.NcmId}]");
            var json=await ChorusClient.GetStringAsync(
                $"https://music.163.com/api/song/chorus?ids={ids}",token);
            using var doc=JsonDocument.Parse(json);
            var root=doc.RootElement;
            if(!root.TryGetProperty("code",out var code) || code.GetInt32()!=200 ||
                !root.TryGetProperty("chorus",out var entries) ||
                entries.ValueKind!=JsonValueKind.Array)return [];
            var result=new List<ChorusSegment>();
            foreach(var entry in entries.EnumerateArray().Take(12)) {
                if(!entry.TryGetProperty("id",out var songId) || songId.GetInt64()!=q.NcmId ||
                    !entry.TryGetProperty("startTime",out var startValue) ||
                    !entry.TryGetProperty("endTime",out var endValue))continue;
                var start=startValue.GetDouble();var end=endValue.GetDouble();
                if(double.IsFinite(start) && double.IsFinite(end) && start>=0 &&
                   end-start>=1000 && end-start<=120000 && end<=q.DurationMs+1000)
                    result.Add(new ChorusSegment(start,end));
            }
            return result.OrderBy(s=>s.startMs).ToArray();
        }catch(Exception e) when (e is HttpRequestException or OperationCanceledException or
            JsonException or InvalidOperationException or FormatException) { return []; }
    }
    // TBL LocalLyricProvider indexes only explicitly chosen music directories
    // plus the Windows Music known folder. No full-disk scanning.
    static string[] LocalRoots(Request q)
    {
        var candidates = (q.LocalFolders ?? []).Take(12).Concat([
            Environment.GetFolderPath(Environment.SpecialFolder.MyMusic)
        ]);
        var roots = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach(var raw in candidates)
        {
            if(string.IsNullOrWhiteSpace(raw) || raw.Length > 1024)continue;
            try {
                var path = Path.GetFullPath(Environment.ExpandEnvironmentVariables(raw.Trim().Trim('"')));
                if(Path.IsPathFullyQualified(path) && Directory.Exists(path))roots.Add(path);
            } catch(Exception e) when (e is ArgumentException or NotSupportedException or PathTooLongException) { }
        }
        return roots.ToArray();
    }
    static async Task<Response?> LookupLocal(Request q, CancellationToken token)
    {
        var roots=LocalRoots(q);
        if(roots.Length==0)return null;
        var track=new TrackInfo(q.TrackKey,q.Title,q.Artist,q.Album,"Local",
            TimeSpan.FromMilliseconds(Math.Max(0,q.DurationMs)));
        // Both the provider and its index are TBL v1.7.4 implementations.
        // The index populates asynchronously: polling avoids treating an
        // initially empty index snapshot as "no lyric file exists".
        using var provider=new LocalLyricProvider(roots);
        var timer=Stopwatch.StartNew();
        while(!token.IsCancellationRequested && timer.ElapsedMilliseconds<2800)
        {
            var doc=await provider.GetLyricsAsync(track,token);
            if(doc is { IsPureMusic:true })
                return new Response(q.TrackKey,"Local","instrumental",true,[],null);
            if(doc?.Lines is { Count: >0 } entries)
            {
                var ordered=entries.Where(line=>!string.IsNullOrWhiteSpace(line.Text))
                    .OrderBy(line=>line.Timestamp).Take(500).ToArray();
                var lines=ordered.Select((line,i)=>new LineResult(
                    line.Timestamp.TotalMilliseconds,
                    i+1<ordered.Length?Math.Max(0,(ordered[i+1].Timestamp-line.Timestamp).TotalMilliseconds):5000,
                    line.Text,line.Translation??string.Empty,
                    // TBL local provider estimates per-character positions for
                    // plain LRC! Do not label those guessed syllables as true
                    // word synchronization. Preserve real line timing only.
                    [],"lrc")).ToArray();
                if(lines.Length>0)return new Response(q.TrackKey,"Local","lrc",false,lines,null);
            }
            await Task.Delay(140,token);
        }
        return null;
    }
    static string RecordingDirectory(Request q)
    {
        // TBL resolved entries alone key by title/artist. Scope by recording too.
        var key=Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(
            JsonSerializer.SerializeToUtf8Bytes(new {q.TrackKey,q.NcmId,q.Title,q.Artist,q.Album,q.DurationMs})));
        return Path.Combine(cacheRoot,key);
    }
    static async Task<Response?> LookupOnline(Request q, CancellationToken token, ILyricSource[]? fixtures=null)
    {
        Response? best=null;
        string? error=null;
        ILyricSource[] providers=fixtures??[new NeteaseLyricSource(),new QqMusicLyricSource(),new KugouLyricSource(),new LrcLibLyricSource()];
        foreach(var provider in providers){
            var dir=Path.Combine(RecordingDirectory(q),provider.ProviderId.Value);
            foreach(var name in new[]{"resolved.json","raw-v1.json","parsed-v1.json"}){
                var path=Path.Combine(dir,name);
                if(File.Exists(path)&&(q.ForceRefresh||File.GetLastWriteTimeUtc(path)<DateTime.UtcNow.AddDays(-7)))
                    File.Delete(path);
            }
        }
        foreach(var provider in providers){
            if(token.IsCancellationRequested){error="timeout";break;}
            using var budget=CancellationTokenSource.CreateLinkedTokenSource(token);
            budget.CancelAfter(2200);
            var source=new CheckedSource(provider,q);
            Response? hit;
            try{hit=await ResolveOne(q,source,budget.Token);}
            catch(OperationCanceledException){error="timeout";continue;}
            catch(HttpRequestException ex){error=ex.StatusCode.HasValue?"api":"network";continue;}
            catch(Exception ex) when(ex is JsonException or FormatException or InvalidDataException){error="parse";continue;}
            catch(Exception ex) when(ex is not OutOfMemoryException){error="api";continue;}
            if(source.ApiError)error="api";
            if(hit==null && source.HasPayload)error??="parse";
            if(source.NetworkError)error="network";
            if(source.TimedOut||budget.IsCancellationRequested)error="timeout";
            if(source.Instrumental)return new Response(q.TrackKey,"Netease","instrumental",true,[],null);
            if(hit==null)continue;
            if(hit.pureMusic){if(provider.ProviderId==KnownLyricProviders.Netease && q.NcmId>0)return hit;continue;}
            if(q.PreferNetease && provider.ProviderId==KnownLyricProviders.Netease)return hit;
            // Show NetEase immediately but keep looking for a verified alternative in word mode.
            if(hit.kind=="timed" && provider.ProviderId!=KnownLyricProviders.Netease){
                if(best?.provider=="Netease")foreach(var (l,i) in hit.lines.Select((l,i)=>(l,i))){
                    if(l.translation.Length>0)continue;
                    var matches=best.lines.Where(x=>Math.Abs(x.time-l.time)<=350 &&
                        x.text.Replace(" ","")==l.text.Replace(" ","")).Take(2).ToArray();
                    if(matches.Length==1)hit.lines[i]=l with {translation=matches[0].translation};
                }
                return q.PreferNetease && error!=null?hit with {error=error}:hit;
            }
            if(best!=null)continue;
            best=hit;
            await File.WriteAllTextAsync(partialPath+".tmp",JsonSerializer.Serialize(hit with {provisional=true}));
            File.Move(partialPath+".tmp",partialPath,true);
        }
        return best!=null?best with {error=error}:new Response(q.TrackKey,"","none",false,[],error??"uncollected");
    }
    static string cacheRoot=Path.Combine(Environment.GetFolderPath(
        Environment.SpecialFolder.ApplicationData),"FloatingCloud","database","ncm-word-v3");
    static string partialPath="";
    static async Task<Response?> ResolveOne(Request q,ILyricSource source,CancellationToken token)
    {
        var cacheDir=Path.Combine(RecordingDirectory(q),source.ProviderId.Value);
        Directory.CreateDirectory(cacheDir);
        var cache=new LyricPipelineCache(
            new JsonLyricCacheStore<RawLyricCacheEnvelope>(Path.Combine(cacheDir,"raw-v1.json")),
            new JsonLyricCacheStore<ParsedLyricCacheEnvelope>(Path.Combine(cacheDir,"parsed-v1.json")));
        using var resolvedCache=new JsonResolvedLyricCache(Path.Combine(cacheDir,"resolved.json"));
        ILyricSource[] sources=[source];
        LyricProviderId[] order=[source.ProviderId];
        using var coordinator=new LyricResolutionCoordinator(sources,
            [new LyricifyPayloadDecoder()],[new LyricifyPayloadParser()],cache,
            trustPolicy:new LyricProviderTrustPolicy(order,order),resolvedLyricCache:resolvedCache,
            sourceSelectionResolver:_=>new LyricSourceSelection(order,null));
        var track=new TrackInfo(q.TrackKey,q.Title,q.Artist,q.Album,
            q.NcmId>0?"Netease":"External",
            TimeSpan.FromMilliseconds(Math.Max(0,q.DurationMs)),
            q.NcmId>0?q.NcmId.ToString():null);
        var resolved=(await coordinator.ResolveWithResultAsync(track,token)).Lyrics;
        if(resolved is null)return null;
        if(source.ProviderId==KnownLyricProviders.Netease && q.NcmId>0){
            if(resolved.CandidateId!=q.NcmId.ToString())return null;
        }else if(!resolved.Diagnostics.TryGetValue("identityScore",out var score) ||
            !int.TryParse(score,out var n) || n<LyricMatchingPolicy.ImmediateAcceptanceScore)return null;
        var parsed=resolved.Content;
        bool real=parsed.TimingProvenance==LyricTimingProvenance.ProviderSupplied &&
            parsed.TimingKind!=LyricTimingKind.LineTimed &&
            (source.ProviderId!=KnownLyricProviders.Netease || parsed.Format==LyricPayloadFormat.Yrc);
        // TBL also recognizes a single non-information line containing "纯音乐"
        // when the parsed provider flag is absent (for example Netease's prose
        // placeholder). Use the same projected document as LyricSyncService.
        var document=ResolvedLyricsCompatibilityProjector.ToLyricDocument(
            resolved,includeInformationLines:false);
        if(document.IsPureMusic)
            return new Response(q.TrackKey,resolved.ProviderId.Value,"instrumental",true,[],null);
        if(parsed.TimingKind==LyricTimingKind.Unsynced)return null;
        var lines=parsed.Lines.Where(line=>!line.IsInformationLine).Take(500)
            .Select(line=>new LineResult(
                line.StartTime.TotalMilliseconds,
                line.EndTime is null?0:Math.Max(0,(line.EndTime.Value-line.StartTime).TotalMilliseconds),
                line.Text,line.Translation??string.Empty,
                !real?[]:line.Segments.Select(seg=>new WordResult(seg.Text,
                    seg.StartTime.TotalMilliseconds,
                    (seg.EndTime-seg.StartTime).TotalMilliseconds)).ToArray(),
                real && line.Segments.Count>0?"timed":"lrc")).ToArray();
        return lines.Length==0?null:new Response(q.TrackKey,resolved.ProviderId.Value,
            lines.Any(line=>line.words.Length>0)?"timed":"lrc",false,lines,null);
    }
    static async Task<Response> Lookup(Request q)
    {
        if(q.Title.Length is <1 or >300 || q.Artist.Length>300 || q.Album.Length>300 ||
            !double.IsFinite(q.DurationMs) || q.DurationMs<0 || q.DurationMs>86400000)
            return new Response(q.TrackKey,"","none",false,[],"invalid metadata");

        var mode=q.Mode is "online-first" or "local-first" or "local-only"
            ? q.Mode : "online-first";
        // Interface availability is only a hint. User-controlled local-only
        // remains deterministic on planes/trains even with a captive Wi-Fi.
        bool online=mode!="local-only" && !q.OfflineHint;
        using var total=new CancellationTokenSource(TimeSpan.FromSeconds(11));
        Response? local=null, remote=null;
        if(mode=="local-first" || !online)
        {
            try {local=await LookupLocal(q,total.Token);}catch(OperationCanceledException){}
            if(local is {pureMusic:true})return local;
            if(local is {lines.Length:>0})return local;
        }
        if(online)
        {
            // Bound the *whole online chain*, not 8 s per provider. Online
            // failures must never block a train user's local files indefinitely.
            using var onlineTimeout=CancellationTokenSource.CreateLinkedTokenSource(total.Token);
            onlineTimeout.CancelAfter(TimeSpan.FromSeconds(7));
            try {remote=await LookupOnline(q,onlineTimeout.Token);}catch(OperationCanceledException){remote=new Response(q.TrackKey,"","none",false,[],"timeout");}
            if(remote is {pureMusic:true})return remote;
            if(remote is {lines.Length:>0})return remote;
        }
        if(mode=="online-first" && online)
        {
            try {local=await LookupLocal(q,total.Token);}catch(OperationCanceledException){}
            if(local is {pureMusic:true})return local;
            if(local is {lines.Length:>0})return local with {error=remote?.error};
        }
        return remote??local??new Response(q.TrackKey,"","none",false,[],
            online?"no verified online or local timed lyrics":"offline-no-local-lyrics");
    }

    public static async Task<int> Main(string[] args)
    {
        if(args is ["--self-test"])return await TestPolicy();
        if(args.Length!=2)return 2;
        var output=args[1];partialPath=output+".partial";
        try {
            // Input is base64-encoded JSON, not shell interpolated metadata.
            var input=Encoding.UTF8.GetString(Convert.FromBase64String(args[0]));
            var q=JsonSerializer.Deserialize<Request>(input,
                new JsonSerializerOptions{PropertyNameCaseInsensitive=true});
            if(q is null)return 3;
            using var chorusTimeout=new CancellationTokenSource(TimeSpan.FromSeconds(3));
            var result=q.ChorusOnly
                ? new Response(q.TrackKey,"","none",false,[],null,
                    await LookupChorus(q,chorusTimeout.Token))
                : await Lookup(q);
            await File.WriteAllTextAsync(output,JsonSerializer.Serialize(result),new UTF8Encoding(false));
            return 0;
        }catch(Exception e) {
            try {
                var response=new Response("","","none",false,[],e switch {OperationCanceledException=>"timeout", HttpRequestException h when h.StatusCode==null=>"network", JsonException or FormatException=>"parse", _=>"api"});
                await File.WriteAllTextAsync(output,JsonSerializer.Serialize(response),new UTF8Encoding(false));
            }catch{ /* parent treats absent output as unavailable */ }
            return 1;
        }
    }
}

sealed class CheckedSource(ILyricSource inner,Request q):ILyricSource
{
    public LyricProviderId ProviderId=>inner.ProviderId;
    public bool NetworkError,Instrumental,TimedOut,ApiError,HasPayload;
    internal static string Edition(string title)=>string.Join("|",System.Text.RegularExpressions.Regex.Matches(
        title.ToLowerInvariant(),@"\b(live|cover|remix|demo|acoustic|instrumental|remaster(?:ed)?|karaoke|edit|sped up|slowed)\b|现场|演唱会|翻唱|伴奏|重制|合唱|录音室|加速|降调|不插电").Select(m=>m.Value));
    public async Task<IReadOnlyList<SourceTrackCandidate>> SearchAsync(LyricSearchPlan plan,CancellationToken token=default)
    {
        try {
            var hits=await inner.SearchAsync(plan,token);
            return hits.Where(c=>ProviderId==KnownLyricProviders.Netease && q.NcmId>0
                ? c.CandidateId==q.NcmId.ToString()
                : Edition(c.Title)==Edition(q.Title) && q.Artist.Length>0 && q.DurationMs>0 &&
                  c.Duration.TotalMilliseconds>0 && Math.Abs(c.Duration.TotalMilliseconds-q.DurationMs)<=3000).ToArray();
        }catch(OperationCanceledException){TimedOut=true;throw;}
        catch(HttpRequestException ex){ApiError=ex.StatusCode.HasValue;NetworkError=!ApiError;throw;}
    }
    public async Task<RawLyricPayload?> FetchAsync(SourceTrackCandidate candidate,CancellationToken token=default)
    {
        try{
            // TBL 1.7.4 collapses both flags to null in MapLyrics. Preserve them
            // at the Lyricify API boundary without making a duplicate request.
            if(inner is NeteaseLyricSource && q.NcmId>0){
                var r=await Lyricify.Lyrics.Helpers.ProviderHelper.NeteaseApi
                    .GetLyricNew(candidate.CandidateId).WaitAsync(token);
                if(r==null){ApiError=true;return null;}
                if(r.Uncollected)return null;
                if(r.Nolyric){Instrumental=true;return null;}
                var yrc=!string.IsNullOrWhiteSpace(r.Yrc?.Lyric);
                var body=yrc?r.Yrc?.Lyric:r.Lrc?.Lyric;
                if(string.IsNullOrWhiteSpace(body))return null;
                HasPayload=true;
                return new RawLyricPayload(ProviderId,candidate.CandidateId,
                    yrc?LyricPayloadFormat.Yrc:LyricPayloadFormat.Lrc,body,
                    yrc?r.Ytlrc?.Lyric??r.Tlyric?.Lyric:r.Tlyric?.Lyric,false,false,new Dictionary<string,string>());
            }
            var payload=await inner.FetchAsync(candidate,token);
            HasPayload|=payload!=null;
            return payload;
        }
        catch(HttpRequestException ex){ApiError=ex.StatusCode.HasValue;NetworkError=!ApiError;throw;}
    }
}
