using TaskbarLyrics.Core.Abstractions;
using TaskbarLyrics.Core.Models;

static partial class Program
{
    sealed class Fixture(LyricProviderId id,string? body,string edition=""):ILyricSource
    {
        public LyricProviderId ProviderId=>id;
        public int Searches;
        public Task<IReadOnlyList<SourceTrackCandidate>> SearchAsync(LyricSearchPlan plan,CancellationToken token=default)
        {
            Searches++;
            var t=plan.OriginalTrack;
            return Task.FromResult<IReadOnlyList<SourceTrackCandidate>>([
                new(id,"123",t.Title+edition,t.Artists,t.Album,t.Duration,plan.Variants[0].Id,new Dictionary<string,string>())]);
        }
        public Task<RawLyricPayload?> FetchAsync(SourceTrackCandidate candidate,CancellationToken token=default)
            =>Task.FromResult(body==null?null:new RawLyricPayload(id,"123",
                body.StartsWith("[0,")?(id==KnownLyricProviders.QQMusic?LyricPayloadFormat.Qrc:LyricPayloadFormat.Yrc):LyricPayloadFormat.Lrc,
                body,null,false,false,new Dictionary<string,string>()));
    }

    static async Task<int> TestPolicy()
    {
        cacheRoot=Directory.CreateTempSubdirectory("fc-policy-").FullName;
        partialPath=Path.Combine(cacheRoot,"partial");
        try{
            var q=new Request("ncm:123","Test Song","Test Artist","Test Album",180000,NcmId:123,ForceRefresh:true);
            const string word="[0,3000](0,1400,0)First(1400,1600,0) line\n[3000,3000](3000,3000,0)Second";
            const string lrc="[00:00.000]First line\n[00:03.000]Second";
            var n=new Fixture(KnownLyricProviders.Netease,word);
            const string qrc="[0,3000]First(0,1400) line(1400,1600)\n[3000,3000]Second(3000,3000)";
            var qq=new Fixture(KnownLyricProviders.QQMusic,qrc);
            async Task Check(string kind,Request request,params Fixture[] sources){
                var result=await LookupOnline(request,CancellationToken.None,sources);
                if(result?.kind!=kind)throw new Exception($"Expected {kind}, got {result}");
            }
            await Check("timed",q with {PreferNetease=true},n,qq);
            if(qq.Searches!=0||File.Exists(partialPath))throw new Exception("YRC did not short circuit");
            await Check("timed",q with {ForceRefresh=false},n);
            if(n.Searches!=1)throw new Exception("cache miss");
            var alternate=await LookupOnline(q,CancellationToken.None,[n,new Fixture(KnownLyricProviders.QQMusic,qrc)]);
            if(alternate?.provider!="QQMusic" || alternate.kind!="timed")throw new Exception("QRC did not replace YRC");
            var original=await LookupOnline(q,CancellationToken.None,[n,new Fixture(KnownLyricProviders.QQMusic,lrc)]);
            if(original?.provider!="Netease" || original.kind!="timed")throw new Exception("Lost YRC fallback");
            File.Delete(partialPath);
            n=new Fixture(KnownLyricProviders.Netease,lrc);
            await Check("lrc",q with {PreferNetease=true},n,qq);
            if(qq.Searches!=0||File.Exists(partialPath))throw new Exception("Original lyrics replaced");
            await Check("timed",q with {PreferNetease=true},qq);
            await Check("timed",q,n,qq);
            if(!File.ReadAllText(partialPath).Contains("\"provisional\":true"))throw new Exception("missing partial");
            await Check("lrc",q,n,new Fixture(KnownLyricProviders.QQMusic,lrc));
            await Check("lrc",q,n,new Fixture(KnownLyricProviders.QQMusic,qrc," (Live)"));
            Console.WriteLine("Policy fixtures passed");
            return 0;
        }finally{Directory.Delete(cacheRoot,true);}
    }
}
