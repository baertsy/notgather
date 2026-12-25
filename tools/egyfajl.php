<?php
// Egyfájlos kiadás: php tools/egyfajl.php kimenet.html
// Az index.html-be ágyazza a stílust, az összes JS modult és a zajszűrőt.
// A fejlesztéshez nem kell, az app enélkül is fut; csak a GitHub kiadáshoz készül.
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

$root = dirname(__DIR__);
$out = $argv[1] ?? 'notgather.html';
$modules = [];

function add_module(string $file): void
{
    global $modules, $root;
    if (isset($modules[$file])) return;
    $modules[$file] = '';
    $src = file_get_contents("$root/$file");
    if ($src === false) { fwrite(STDERR, "Hiányzik: $file\n"); exit(1); }
    // a relatív importokból "ng/…" nevek lesznek, ezeket az oldal import mapje oldja fel
    $modules[$file] = preg_replace_callback('~((?:^|[;}\s])from\s*|^import\s*|\bimport\()([\'"])(\.{1,2}/[^\'"]+)\2~m', function ($m) use ($file) {
        $p = [];
        foreach (explode('/', dirname($file) . '/' . $m[3]) as $x) {
            if ($x === '..') array_pop($p); elseif ($x !== '.') $p[] = $x;
        }
        $target = implode('/', $p);
        add_module($target);
        return $m[1] . $m[2] . 'ng/' . $target . $m[2];
    }, $src);
}
add_module('assets/js/app.js');

$rn = "$root/assets/vendor/rnnoise";
$files = ['workletProcessor.js' => 'text/javascript', 'rnnoise.wasm' => 'application/wasm', 'rnnoise_simd.wasm' => 'application/wasm'];
foreach ($files as $f => $type) $files[$f] = [$type, base64_encode(file_get_contents("$rn/$f"))];

// A "<" jelek kódolva mennek, hogy egyetlen forrás se zárhassa le a <script> elemet.
$json = json_encode(['modules' => $modules, 'files' => $files], JSON_HEX_TAG | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
$licenses = "three.js:\n" . file_get_contents("$root/assets/vendor/three/LICENSE") . "\nRNNoise szűrő:\n" . file_get_contents("$rn/LICENSE");
$css = file_get_contents("$root/assets/css/app.css");
if (stripos($css, '</style') !== false) { fwrite(STDERR, "A CSS lezárná a <style> elemet\n"); exit(1); }

$boot = <<<'JS'
(() => {
  const el = document.getElementById('ng-bundle'), { modules, files } = JSON.parse(el.textContent);
  el.remove();
  const url = (data, type) => URL.createObjectURL(new Blob([data], { type }));
  window.__NG_FILES = {};
  for (const [k, [type, b64]] of Object.entries(files)) window.__NG_FILES[k] = url(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), type);
  const imports = {};
  for (const [k, src] of Object.entries(modules)) imports['ng/' + k] = url(src + '\n//# sourceURL=' + k, 'text/javascript');
  const map = document.createElement('script');
  map.type = 'importmap';
  map.textContent = JSON.stringify({ imports });
  document.head.append(map);
  const app = document.createElement('script');
  app.type = 'module';
  app.textContent = "import 'ng/assets/js/app.js';";
  document.body.append(app);
})();
JS;

$html = file_get_contents("$root/index.html");
$swap = function (string $re, string $new) use (&$html) {
    $html = preg_replace_callback($re, fn () => $new, $html, -1, $n);
    if ($n !== 1) { fwrite(STDERR, "Nem található az index.html-ben: $re\n"); exit(1); }
};
$swap('~<link rel="stylesheet"[^>]*>~', "<style>\n$css</style>");
$swap('~<script type="module"[^>]*></script>~', "<script type=\"application/json\" id=\"ng-bundle\">$json</script>\n  <script>\n$boot\n  </script>\n  <!--\n" . str_replace('--', '- -', $licenses) . '-->');
file_put_contents($out, $html);
printf("%s: %d modul, %.1f MB\n", $out, count($modules), strlen($html) / 1048576);
