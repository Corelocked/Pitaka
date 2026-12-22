# Design System Strategy: The Financial Atelier



> **Brand color: teal.** The owner decided on 2026-12-22 that Pitaka's brand is teal, matching the palette the app already ships in `src/Redesign.css`. The earlier "Emerald and Gold" palette is retired; do not reintroduce emerald.



## 1. Overview & Creative North Star

The Creative North Star for this design system is **"The Digital Private Bank."**



We are moving away from the loud, "disruptor" aesthetic of early fintech and pivoting toward a high-end, editorial experience that evokes the quiet confidence of a heritage institution. The system rejects the generic "app-template" look by utilizing intentional asymmetry, expansive negative space, and a sophisticated tonal depth.



Rather than relying on borders and boxes, the layout feels organic and curated. We prioritize a high-contrast typography scale and layered, monochromatic surfaces to create an interface that feels like an invitation to a premium financial lifestyle, prioritizing trust, security, and meticulous attention to detail.



---



## 2. Colors: Sophisticated Tonalism

Our palette tells a "Deep Teal and Amber" story, supported by a cool, softly tinted off-white foundation. The source of truth for every value below is `src/Redesign.css`; native surfaces (Android widgets, launcher icon, browser chrome) mirror it.



### Brand Palette (Light)

| Token | Hex | CSS variable | Usage |
|---|---|---|---|
| `primary` | #0b6673 | `--primary-color` | Brand teal: links, active states, progress, charts |
| `primary_container` | #07515c | `--primary-700` / `--button-primary-background` | Primary buttons, deep brand fills |
| `primary_container_strong` | #063f48 | `--primary-800` / `--button-primary-hover` | Pressed/hover states, native status-bar dark |
| `primary_fixed` | #d8eef0 | `--primary-light` | Tinted chips, hover rows, selected states |
| `on_primary_fixed_variant` | #075b67 | `--text-accent` | Teal text on light surfaces and on `primary_fixed` |
| `on_primary` | #ffffff | `--text-strong-on-brand` | Text and icons on teal fills |
| `secondary` | #b56a16 | `--secondary-color` | "Amber" accent, used sparingly |
| `secondary_container` | #fff0d6 | `--secondary-light` | Amber-tinted chips |



### Brand Palette (Dark)

| Token | Hex | CSS variable | Usage |
|---|---|---|---|
| `primary` | #6ed3cf | `--primary-color` | Brand teal lifted for dark surfaces |
| `primary_hover` | #8de0dc | `--primary-hover` / `--text-accent` | Hover states and teal text on dark surfaces |
| `primary_container` | #0b6673 | `--button-primary-background` | Primary buttons (white text stays AA) |
| `primary_fixed` | #183b45 | `--primary-light` | Tinted chips and selected rows |
| `secondary` | #f0b65c | `--secondary-color` | Amber accent |



### Semantic Colors

Green is reserved for meaning, not brand. Income and success use green; expense and danger use red. Never use semantic green as a brand color.

* **Income / Success:** #18794e (dark: #67ce98)

* **Expense / Danger:** #b53b35 (dark: #ff9188)

* **Warning:** #966316 (dark: #f4c76b)



### The "No-Line" Rule

**Explicit Instruction:** Designers are prohibited from using 1px solid borders to section content. Boundaries must be defined solely through background color shifts. For example, a card utilizing `surface_container_lowest` should sit on a background of `surface`. The eye should perceive depth through value changes, not structural lines.



### Surface Hierarchy & Nesting

Treat the UI as a physical stack of fine paper or frosted glass.

* **Base:** `surface` (#f2f5f7; dark #0b1219)

* **Level 1 (Subtle Inset):** `surface_container_low` (#e8eef2; dark #182633)

* **Level 2 (Active Cards):** `surface_container_lowest` (#ffffff; dark #121c26)

* **Level 3 (High Prominence):** `surface_bright` (#ffffff; dark #1b2a36)

* **Text:** `on_surface` (#102a43; dark #f3f7fa), `on_surface_variant` (#526579; dark #b4c1cc), `on_surface_muted` (#6f8090; dark #91a2af)



### The "Glass & Gradient" Rule

To elevate beyond flat design, use Glassmorphism for floating overlays (e.g., navigation bars or modals). Use a 20% opacity of `surface` with a 20px-40px backdrop blur.

* **Signature Textures:** Hero cards and main CTAs may use a subtle linear gradient from #075b67 to #0b7380 at a 135-degree angle (`--gradient-primary`). This adds a "silk" sheen that feels expensive and intentional.



### Native & Platform Surfaces

Native surfaces follow the same palette so the app, the browser chrome and the home screen read as one brand.

* **Browser chrome / PWA:** `theme-color` #0b6673 (light) and #0b1219 (dark); manifest `theme_color` #0b6673, `background_color` #f2f5f7.

* **Android theme:** `colorPrimary` #0b6673 (night #6ed3cf), `colorPrimaryDark` #063f48 (night #0b1219), `colorAccent` #b56a16 (night #f0b65c). Launcher icon background #07515c.

* **Android widgets:** surfaces, text and accents mirror the light and dark tokens above (`android/app/src/main/res/values*/colors.xml`). Widget text must meet WCAG AA (4.5:1) on both widget surfaces, so the light widget muted text is one step darker (#5f7183) than the app's `--text-muted`.


---



## 3. Typography: Editorial Authority

The type system uses a dual-font approach to balance character with utility.



* **Display & Headline (Manrope):** A geometric sans-serif with a high x-height. These are used for big numbers and section headers to convey modernity and strength.

* *Usage:* `display-lg` for account balances; `headline-sm` for section titles.

* **Title & Body (Inter):** A hyper-legible sans-serif for functional data. Inter provides the "utility" required for financial trust.

* *Usage:* `title-md` for form labels; `body-md` for transaction details.



**The Identity Logic:** The extreme scale difference between a `display-lg` balance and a `label-sm` timestamp creates a "magazine" feel, making the data feel important and the UI feel spacious.



---



## 4. Elevation & Depth: Tonal Layering

We do not use shadows to represent "elevation" in the traditional sense; we use them to represent "ambience."



* **The Layering Principle:** Depth is achieved by stacking surface-containers. An element is "closer" to the user when it is whiter (`surface_container_lowest`) and "further" when it blends into the background (`surface_dim`).

* **Ambient Shadows:** For floating elements (like a Bottom Sheet), use a shadow with a blur of `32px` at `6%` opacity. The shadow color must be a tinted version of `on_surface` (#102a43, e.g. `rgba(16, 42, 67, 0.06)`), never a pure, flat black.

* **The "Ghost Border" Fallback:** If a container requires more definition for accessibility, use a "Ghost Border": 1px stroke using `outline_variant` at **15% opacity**.



---



## 5. Components: Refined Interaction



### Buttons

* **Primary:** `primary_container` (#07515c) fill, or the signature teal gradient on hero actions, `xl` (0.75rem) roundedness. No border. Text is `on_primary`.

* **Secondary:** `surface_container_highest` background with `primary` text.

* **Tertiary:** No background. Bold `primary` text with a 2px underline offset by 4px of whitespace.



### Input Fields

* **Default State:** Background `surface_container_low`. No border.

* **Focus State:** Subtle `primary` ghost border (20% opacity) and a soft ambient glow.

* **Labeling:** Labels use `label-md` in `on_surface_variant`, positioned with a `1.5` (0.375rem) spacing above the input.



### Cards & Lists

* **The Divider Forbid:** Never use horizontal lines to separate list items. Use `spacing-4` (1rem) of vertical whitespace or alternating subtle background shifts (`surface` to `surface_container_low`).

* **Roundedness:** All cards must use `xl` (0.75rem) corner radius to soften the financial data and make the app feel approachable.



### Specialized Fintech Components

* **The Value Indicator:** A pill-shaped chip for percentage changes. Neutral/brand: `primary_fixed` background with `on_primary_fixed_variant` text. Gains and losses use the semantic income/expense colors.

* **Amount Display:** Use `display-sm` for primary figures, ensuring the currency symbol is a weight lighter than the digits to keep the focus on the value.



---



## 6. Do's and Don'ts



### Do

* **DO** use extreme whitespace. If you think there is enough padding, add `spacing-4` more.

* **DO** use "Amber" (`secondary`) only for meaningful accents—like an "Elite" status badge or a primary "Save" icon.

* **DO** utilize `surface_container_lowest` for the most important interactive element on the screen to make it "pop" naturally.



### Don't

* **DON'T** use 100% opaque borders. They create "visual noise" that contradicts the high-end editorial goal.

* **DON'T** use the original bright green (#5CB85C) or the retired emerald (#023616 / #1e4d2b) as brand colors. Always use the teal `primary` (#0b6673) for a calm, trustworthy aesthetic. Green belongs to income and success only.

* **DON'T** crowd the screen. If a view feels busy, move secondary information into a "Details" sheet using the Glassmorphism blur.