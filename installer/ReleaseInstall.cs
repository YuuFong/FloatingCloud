using System.Reflection;
using System.Security.Cryptography;
using System.Text.Json;

namespace FloatingCloud.Setup;

internal sealed partial class SetupForm
{
    private static bool ShouldDownload(string tag, string? bundled)
    {
        if (!tag.StartsWith('v') || ParsePluginVersion(tag[1..]) is not { Prerelease: false } latest)
            throw new InvalidDataException("正式版标签无效。");
        if (bundled is null) return true;
        var local = ParsePluginVersion(bundled) ?? throw new InvalidDataException("内置版本无效。");
        return latest.Number > local.Number || (latest.Number == local.Number && local.Prerelease);
    }

    private static bool TestReleaseSelection() =>
        ShouldDownload("v1.10.0", "1.9.9") && ShouldDownload("v1.0.0", "1.0.0-beta") &&
        !ShouldDownload("v1.0.0", "1.0.0") && !ShouldDownload("v1.0.0", "1.0.1") &&
        ShouldDownload("v1.0.0", null);

    private Task InstallFromGithubAsync() => InstallReleaseAsync(false);
    private Task<string?> InstallPreferredAsync() => InstallReleaseAsync(true);

    private async Task<string?> InstallReleaseAsync(bool automatic)
    {
        CheckRequirements();
        var temp = Path.Combine(Path.GetTempPath(), $"FloatingCloud-{Guid.NewGuid():N}.plugin");
        var local = temp + ".bundled";
        try
        {
            string? bundled = null;
            if (automatic)
            {
                await using var source = Assembly.GetExecutingAssembly().GetManifestResourceStream(BundledResource)
                    ?? throw new InvalidDataException("内置插件包缺失。");
                await using (var output = File.Open(local, FileMode.CreateNew, FileAccess.Write))
                    await source.CopyToAsync(output);
                bundled = ValidatePackage(local);
            }

            string? online;
            var reason = "内置包已是同版或更新";
            try
            {
                online = await DownloadReleaseAsync(bundled, temp);
            }
            catch (Exception ex) when (automatic && ex is HttpRequestException or OperationCanceledException
                or IOException or InvalidDataException or JsonException or InvalidOperationException
                or KeyNotFoundException or FormatException or NotSupportedException)
            {
                online = null;
                reason = "在线获取或校验失败，已回退到内置包";
            }

            // Installation and downgrade confirmation must never trigger a second install.
            if (!InstallPlugin(online is null ? local : temp, !automatic)) return null;
            return online is null ? $"v{bundled}（{reason}）" : $"v{online}（GitHub 正式版）";
        }
        finally
        {
            File.Delete(temp);
            File.Delete(local);
        }
    }

    private async Task<string?> DownloadReleaseAsync(string? bundled, string temp)
    {
        SetStatus("正在检查 GitHub 最新正式版…");
        using var query = new CancellationTokenSource(TimeSpan.FromSeconds(bundled is null ? 30 : 7));
        using var release = await _http.GetAsync(ReleaseApi, query.Token);
        release.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await release.Content.ReadAsStringAsync(query.Token));
        var root = json.RootElement;
        var tag = root.GetProperty("tag_name").GetString() ?? "";
        if (root.GetProperty("draft").GetBoolean() || root.GetProperty("prerelease").GetBoolean())
            throw new InvalidDataException("该版本尚未正式发布。");
        if (!ShouldDownload(tag, bundled)) return null;

        var name = $"FloatingCloud-{tag}.plugin";
        var asset = root.GetProperty("assets").EnumerateArray()
            .FirstOrDefault(item => item.GetProperty("name").GetString() == name);
        if (asset.ValueKind == JsonValueKind.Undefined)
            throw new InvalidDataException($"最新正式版缺少 {name}。");
        var url = AllowedDownload + tag + "/" + name;
        var size = asset.GetProperty("size").GetInt64();
        if (asset.GetProperty("browser_download_url").GetString() != url || size is <= 0 or > MaxPackageBytes)
            throw new InvalidDataException("发布包地址或大小无效。");

        SetStatus($"正在下载 FloatingCloud {tag}…");
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(bundled is null ? 180 : 60));
        var token = timeout.Token;
        using var response = await _http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, token);
        response.EnsureSuccessStatusCode();
        await using var input = await response.Content.ReadAsStreamAsync(token);
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        await using (var output = File.Open(temp, FileMode.CreateNew, FileAccess.Write))
        {
            var buffer = new byte[65536];
            int count;
            while ((count = await input.ReadAsync(buffer, token)) > 0)
            {
                if (output.Position + count > size) throw new InvalidDataException("下载超过声明大小。");
                hash.AppendData(buffer, 0, count);
                await output.WriteAsync(buffer.AsMemory(0, count), token);
            }
            if (output.Position != size) throw new InvalidDataException("下载不完整。");
        }
        var digest = "sha256:" + Convert.ToHexString(hash.GetHashAndReset());
        if (!asset.TryGetProperty("digest", out var expected) ||
            !digest.Equals(expected.GetString(), StringComparison.OrdinalIgnoreCase) ||
            ValidatePackage(temp) != tag[1..])
            throw new InvalidDataException("插件包 SHA-256 或版本校验失败。");
        return tag[1..];
    }
}
