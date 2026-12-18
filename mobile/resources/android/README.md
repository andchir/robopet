# RoboPet launcher icon

The Capacitor sync hook copies [the original transparent PNG](../../../images/robopet-icon.png)
and this directory's `res/` files into the generated Android project.
Run `npx cap sync android` from `mobile/` after changing the artwork.
The Android 7 icon uses a round background. Android 8 and later use an
[adaptive icon](https://developer.android.com/develop/ui/views/launch/icon_design_adaptive)
with a separate foreground, background and a monochrome version for themed icons.

The foreground insets match the original 1312 × 1199 canvas. Check the ear tips
under a circular launcher mask if replacing the art.

## Launch screen

The sync hook applies `RoboPetLaunchTheme` to the launch activity. Android 12+
uses the adaptive launcher icon directly. Android 7–11 use the same head and
gradient in a 288dp drawable for the AndroidX splash mask. The first Ionic
page activation dismisses the splash, with an eight-second fallback if
startup fails. To check a cold launch, force-stop RoboPet and tap its icon.

## Original ImageGen prompt

Built-in ImageGen, transparent background.

> Use case: logo-brand. Design a single production quality 3D mascot head as the foreground art for the RoboPet Android launcher icon. Square canvas, genuinely transparent background. An original friendly little robot kitten, head only, perfectly frontal, centered, looking at you, balanced symmetrical silhouette. A smooth gently rounded warm-white ceramic shell with two short triangular rounded cat ears integrated into the top corners, mint turquoise inner ears. Big deep midnight navy glass face visor shaped like a soft wide rounded rectangle inset in the white rim. Two very expressive large perfectly round bright icy-white eyes with luminous blue irises, dark round pupils and tiny white specular glints, friendly direct eye contact. A single small thick mint U-shaped smile centered below the eyes. White shell catches subtle cool blue reflected light along bottom. Beautiful simple industrial design, softly beveled premium toy-like materials, soft directional studio reflections, clean bold shapes with outstanding readability at 48px. The entire head should occupy about 90% of the image width. Slightly wider than tall. Keep both ears and the whole silhouette fully visible. Outside head must be transparent. No body, no neck, no whiskers, no nose, no lettering, no other symbols or objects, no antenna, no headphones, no backdrop, no surrounding colored tile or app icon frame, no external shadow.
