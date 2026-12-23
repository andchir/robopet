# RoboPet launcher icon

The [transparent foreground](../../../images/robopet-icon.png) and the
[browser favicon](../../src/assets/icon/favicon.png) come from the same
`FaceRenderer` as the animated robot. The export uses the neutral pose with
a slight smile and heavier brows and mouth for small sizes.

To refresh the PNGs after changing the face, run `node scripts/export-icon.cjs`
from `mobile/` with Playwright and Chromium available. Set `PLAYWRIGHT_MODULE`
and `CHROME_PATH` to use an external Playwright installation or Chrome binary.
The normal build uses the checked-in assets and does not run this export.

Run `npx cap sync android` from `mobile/` to copy the foreground and this
directory's `res/` files into the generated Android project. Android 7 uses a
48dp round icon. Android 8 and later centre the square foreground in the
72dp visible area of the 108dp adaptive icon. If the face geometry changes,
update `res/drawable/robopet_monochrome.xml` to match for themed icons.

## Launch screen

The sync hook applies `RoboPetLaunchTheme` to the launch activity. Android 12+
uses the adaptive launcher icon directly. Android 7–11 use the same face and
gradient in a 288dp drawable for the AndroidX splash mask. The first Ionic
page activation dismisses the splash, with an eight-second fallback if
startup fails. To check a cold launch, force-stop RoboPet and tap its icon.
