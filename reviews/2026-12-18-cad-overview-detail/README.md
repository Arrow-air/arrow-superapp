# Shared CAD overview: more detail, still fast (18 Dec 2026)

Julius, 18 Dec: the Caribou overview on app.arrowair.com is "really low poly", and it can go higher
and still load fast, as on build.jfw.engineering/#/caribou.

- `bay-before-after.jpg`: the bay Julius showed, from the same side (the sixth Tattu pack over the
  Longshot test pack, the motor in front). Left: main. Right: this change.
- `closeups-before-after.jpg`: the motor and that Tattu pack, closer.

Both are the app's own viewer (CompareScene) with the published layers of Caribou main at 368fa65,
one fixed camera for before and after, on the Mac mini's GPU. The green and pink patches on the top
plate are the two packs in one bay (decision d-2f6ca takes the Longshot pack out).

## Measured

Headless Chrome on the same machine, a fresh profile with the cache off, 1340 x 860, median of three
runs. Our page on the app's own production server (scripts/cad/production.mjs) locally, the private
CAD reader answered from recorded live reads; Julius's page live. Time to first frame: the first frame
with model triangles; full model: when the triangle count stops changing. Triangles and draw calls are
counted in WebGL; GPU memory is the buffers in use; JS heap after a garbage collection.

| | Bytes | First frame | Full model | Triangles | Draw calls | GPU buffers | JS heap |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Before (main), 50 Mbit/s, 40 ms | 21.88 MB | 2.15 s | 4.02 s | 2,051,597 | 133 | 40.5 MB | 65 MB |
| After, 50 Mbit/s, 40 ms | 4.12 MB | 0.62 s | 1.14 s | 2,458,672 | 10 | 65.9 MB | 85 MB |
| build.jfw.engineering, 50 Mbit/s, 40 ms | 3.40 MB | 3.75 s | 3.98 s | 1,664,002 | 457 | 22.5 MB | 34 MB |
| Before (main), no limit | 21.88 MB | 1.84 s | 2.65 s | | | | |
| After, no limit | 4.12 MB | 0.24 s | 0.44 s | | | | |
| build.jfw.engineering, no limit | 3.40 MB | 4.13 s | 4.45 s | | | | |

app.arrowair.com itself, measured the same way earlier that morning: 22.2 MB, first frame 3.2 s,
full model 6.2 s.

Of the 4.12 MB after: 3.09 MB the ten overview layers (was 8.3 MB of native previews and 6.1 MB of
airframe meshes), 0.36 MB the ten section reads (5.2 MB before gzip), 0.59 MB scripts and styles
(2.05 MB before gzip), 0.07 MB fonts. Our layers name every one of the 22,678 bodies for picking (about 230 KB of the
3.09 MB); Julius's model carries no names.
