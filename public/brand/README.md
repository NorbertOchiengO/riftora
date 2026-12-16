# Brand assets

| File | What it is |
| --- | --- |
| `riftora-logo.png` | The official RIFTORA logo, transparent margin trimmed (pixels unchanged). Dark green artwork: use on light surfaces or a sand plate. |
| `riftora-logo-640.png` | Same logo, smaller. |
| `favicon-32.png`, `favicon-192.png`, `favicon-512.png`, `apple-touch-icon.png` | Derived from the sun-and-mountain part of the logo on a Warm Sand tile. |
| `riftora-emblem.png`, `riftora-emblem-512.png`, `og-image.jpg` | Pictorial emblem and 1200x630 share image already present in this folder. |

**Replacing the logo:** keep the same file name and transparent background. If the proportions change, update
`logoAspect` (width / height) in `src/data/brand.js`.
**A dedicated small-size emblem or one-colour (light) logo for dark backgrounds** was not supplied. If you have one, add it
here and use it in `src/components/Logo.jsx`.
