# Burhan design system: "Proof"

Source of truth for how Burhan Verify and Burhan Command look and behave. The stylesheet is
apps/web/app/burhan.css; the design boards and the Next.js app both load that same file.

## 1. Direction and face: the pastel edition (decision D-31)

- Palette: "Proof, pastel edition", Parth's choice (D-31). It replaces the earlier teal framed sheet and
  overrides any older rule about violet, tinted tiles, or keeping colour on data only. The palette was
  inspired by a reference screen the team chose (an AI scam detection app concept). It is an inspiration
  only: no assets, copy, icons, or layout were taken from it.
- Structure: framed sheet. The chrome is one warm peach L-shaped frame (sidebar plus 48px top bar in
  Command, the top bar in Verify). Work sits on a lilac-grey ground (#f5f4f8) of white cards with 14px
  corners and no resting shadow. On a phone the frame disappears and the ground becomes the screen.
- Colour roles:
  - Pastel blocks (lavender, mint, butter, peach, blush, each with a soft version) mark places and
    actions: home action rows, KPI cells, feature cards, wells. They are applied with one b-tile class per
    element (section 3.1). A tile never carries status meaning on its own.
  - Black (#121214) is for actions: filled pill buttons, the selected chip, segment or count card, the
    active bottom-nav icon, done steps, toggles that are on. One filled black pill per screen.
  - Periwinkle (#5b6ad0) is the one data and selection hue: main chart series, progress, focus ring,
    the running step. As text on the ground or a tile use data ink (#2f3a8f).
  - Status keeps its own pairs (section 3): verdict cards are full pastel blocks with dark text of the
    same hue; pills and banners use the lighter status tint.
- Face (what makes it Burhan and not a kit):
  1. Evidence is always IBM Plex Mono: domains, URLs, Burhan codes, case references, IBANs, phone numbers,
     hashes, IP addresses. Class b-ev (or b-mono). It is always left-to-right, also inside Arabic text.
  2. Peach chrome, lilac-grey ground, white cards, pastel blocks, black pills.
  3. Answers with their proof: the verdict block plus the marked message, never a score.
- Signature elements:
  - Verify: the proof block. The citizen's own message with the warning signs marked in place
    (b-proof with b-mark spans), never a score or a gauge.
  - Command: the exposure clock. A mono timer (b-timer) plus the exposure bar (b-expo) from first live
    to neutralized, in a blush-soft tile while counting and a mint-soft tile once stopped.
- Still never: gradients, glows, glass, resting shadows (only floating surfaces: sheet, dialog, menu,
  toast), emoji, sparklines on KPIs, zebra tables, uppercase tracked labels. The only icon background is
  the b-icon-dot (a white circle behind an icon inside a pastel tile).
- Tone: calm, official, friendly. Never alarmist beyond the evidence.

## 2. Tokens (every token in :root of burhan.css)

| Token | Value | Role |
|---|---|---|
| --b-peach | #eedbd1 | Pastel block: Directory entity header, role card, Network Map report nodes |
| --b-peach-soft | #f2e6df | Soft block: chrome (same as --b-frame), payload previews, KPI cell 4 |
| --b-lavender | #bec8f9 | Pastel block: "Check a Burhan code", Ask intro, user chat bubble, avatar |
| --b-lavender-soft | #e4e8fd | Soft block: AI suggestion wells, report banners, KPI cell 1, running step dot |
| --b-mint | #cfe5df | Pastel block: "Ask Burhan" action, role card |
| --b-mint-soft | #e3f1ee | Soft block: "Go to the real one", sealed message, stopped clock, KPI cell 2 |
| --b-butter | #e0cc81 | Pastel block: "Official Directory" action, role card |
| --b-butter-soft | #f3e8bf | Soft block: partner deadline, demo badge, KPI cell 3 |
| --b-blush | #f9c6d0 | Pastel block (full; also the Confirmed fake verdict background) |
| --b-blush-soft | #fde3e8 | Soft block: published warnings, running clock, New today, fake seal attempts |
| --b-frame | #f2e6df | Chrome: Command sidebar and top bar, Verify top bar |
| --b-ground | #f5f4f8 | Page ground under the cards (b-sheet, b-vmain, b-phone) |
| --b-surface | #ffffff | Cards, tables, inputs, bottom navigation |
| --b-well | #f1eff5 | Neutral well, button hover |
| --b-active | #ebe8f1 | Active row, exposure bar track |
| --b-border | #e6e3ec | Card and button edges (decorative) |
| --b-rule | #eeecf2 | Table and list rules |
| --b-control | #cfccd8 | Input and control borders |
| --b-ink | #121214 | Body text and icons |
| --b-muted | #55565f | Secondary text (7.29:1 on white, 6.65:1 on the ground) |
| --b-faint | #676872 | Tertiary text, chevrons (5.53:1 on white) |
| --b-brand | #121214 | Filled actions: black pills, selected chips and segments, active nav icon |
| --b-brand-hover | #2b2b30 | Hover on black actions |
| --b-accent | #5b6ad0 | Data and selection hue: chart series, progress, focus, links (4.75:1 on white) |
| --b-accent-ink | #2f3a8f | Periwinkle as text on tints, info pill text (8.13:1 on --b-accent-bg) |
| --b-accent-bg | #e4e8fd | Info pill background |
| --b-accent-line | #bec8f9 | Info pill border |
| --b-ok, --b-ok-bg, --b-ok-line | #1b6457, #d9eee9, #abd1cb | Verified official and resolved: pills, banners, good deltas |
| --b-warn, --b-warn-bg, --b-warn-line | #6d5208, #f5ebc4, #e0cc81 | Suspicious and medium: pills, banners, marks |
| --b-danger, --b-danger-bg, --b-danger-line | #9b1f3a, #fde1e6, #f4b3c0 | Confirmed fake and critical: pills, banners, marks |
| --b-neutral, --b-neutral-bg, --b-neutral-line | #4a4b57, #ecebf1, #d8d6e0 | Not verified, inactive: pills |
| --b-v-ok, --b-v-ok-bg | #154f45 on #cfe5df | Verified official verdict card (mint block) |
| --b-v-warn, --b-v-warn-bg | #5a4306 on #ecdb98 | Suspicious verdict card (butter block) |
| --b-v-danger, --b-v-danger-bg | #861a31 on #f9c6d0 | Confirmed fake verdict card (blush block) |
| --b-v-neutral, --b-v-neutral-bg | #3f404b on #e3e2e9 | Not verified verdict card (lilac-grey block) |
| --b-chart-1 | #5b6ad0 | Main chart series |
| --b-chart-2 | #b4b2c0 | Baseline reference line (dashed) |
| --b-chart-3 | #a48420 | Third series or target line |
| --b-live | #a8233f | Running exposure timer text |
| --b-live-fill | #d0506a | Exposure bar fill while exposed |
| --b-done-fill | #3c937f | Exposure bar fill once stopped |
| --b-r-sm, --b-r-md, --b-r-lg | 8, 14, 22 px | Radii (pills and black buttons are fully round) |
| --b-float | 0 12px 32px rgba(18, 18, 20, 0.16) | Shadow for floating surfaces only |
| --b-sans, --b-sans-ar, --b-mono | IBM Plex Sans, IBM Plex Sans Arabic, IBM Plex Mono | Type families |

Type: IBM Plex Sans (400, 500, 600), IBM Plex Sans Arabic for Arabic, IBM Plex Mono for evidence.
Sizes: 12 (meta), 13 (labels), 14 (Command body), 16 (Verify body), 18 (h2), 24 (h1 and verdict title),
26 (KPI value), 30 (exposure timer). Nothing under 12px. Tabular figures everywhere; numbers right-aligned
in tables (b-num).

Charts: one periwinkle series (--b-chart-1), a dashed grey baseline (--b-chart-2), 3 to 5 faint gridlines
(--b-rule), 12px grey tick labels, a labelled target line. No chart library on the canvas.

Spacing: 4px scale. Command gutter 24 (16 on a phone). Verify gutter 16, sections 20 apart.
Touch targets: at least 44px in Verify and on any phone layout.

## 3. Status language (shared by both apps)

Always icon plus word plus colour. Never colour alone. Never the word "safe".

| Meaning | Class | lucide icon | English | Arabic (draft) | Verdict card (text on background, ratio) | Pill and banner (text on background, ratio) |
|---|---|---|---|---|---|---|
| verified_official | b-verdict--ok, b-pill--ok | shield-check | Verified official | رسمي وموثّق | #154f45 on mint #cfe5df, 7.12:1 | #1b6457 on #d9eee9, 5.77:1 |
| suspicious | b-verdict--warn, b-pill--warn | triangle-alert | Suspicious | مشبوه | #5a4306 on butter #ecdb98, 6.76:1 | #6d5208 on #f5ebc4, 6.14:1 |
| confirmed_fake | b-verdict--danger, b-pill--danger | octagon-x | Confirmed fake | احتيال مؤكد | #861a31 on blush #f9c6d0, 6.35:1 | #9b1f3a on #fde1e6, 6.45:1 |
| not_verified | b-verdict (lilac-grey), b-pill | circle-help | Not verified | غير موثّق | #3f404b on #e3e2e9, 7.98:1 | #4a4b57 on #ecebf1, 7.28:1 |

Info pills (Sent, Received, In progress) are #2f3a8f on #e4e8fd, 8.13:1. Plain pills are muted text on white.
Verdict cards are full pastel blocks with no border. All ratios are WCAG 2 contrast ratios; every pair
passes AA for normal text (4.5:1).

Confidence is shown in words with three segments (b-conf): High confidence, Medium confidence, Low confidence.
Severity: critical and high use danger, medium uses warn, low uses neutral.
Case status pills: New and Triage (plain), Verified (danger: a confirmed fake is live), Action (warn),
Monitoring (info), Closed and Resolved (ok). Takedown: Draft, Pending approval (plain), Sent, Received,
In progress (info), Action taken and Resolved (ok), Can't act and Need more info (warn), Escalated (danger).
Look-alike risk: Unregistered (plain), Watch (neutral), Warning (warn), Critical (danger).
Warning signs in a message: b-mark (dotted underline #8a6a0c on #f5e6a6, medium) and b-mark--high (solid
underline #b3263f on #fbd0d8, high and critical). The underline style differs as well as the colour.

Trust labels that must be visible: "Demo environment: simulated data" (b-demo, butter-soft) in the Command
top bar; "(simulated)" after every partner name; "AI generated" (b-ai) next to AI text in Command;
"Replayed" in the investigation footer; "Demo placeholder" next to unverified channels; scam page
screenshots are the b-watermark block reading SIMULATED SCAM EXAMPLE. AI suggests, a named human
decides: the suggestion box and the decision buttons are always separate.

### 3.1 Tile spec (where each pastel block goes)

One tile class per element: b-tile--lavender, b-tile--mint, b-tile--butter, b-tile--peach, b-tile--blush
and the -soft versions. b-icon-dot puts a white circle behind an icon inside a tile. Boards and the app
apply this list exactly, so they stay consistent.

| Place | Tiles |
|---|---|
| Verify home (phone and laptop) | "Check a Burhan code" lavender, "Ask Burhan" mint, "Official Directory" butter, each icon in a b-icon-dot. Published warning banner blush-soft. |
| Verify results | "Go to the real one" mint-soft. Recovery "Report it in Burhan" lavender-soft. Report sent: campaign banner lavender-soft. Seal comparison: the department's message mint-soft (through b-sealed), the pasted message white. |
| Directory | Entity header card peach; list rows white. |
| Ask Burhan | The intro "How can I help" card or first assistant bubble lavender; suggested prompts white pills. |
| P1 screens | Payment Guard input card white. Alert rows white, the newest blush-soft. |
| Command overview | KPI cells lavender-soft, mint-soft, butter-soft, peach-soft in that order. Chart and table cards white. |
| Case summary (also read-only and phone) | Exposure clock card blush-soft while running, mint-soft when stopped (partner "Action taken" screens). AI suggestion well lavender-soft. Decision card white. |
| Investigation and evidence | Report suggestion lavender-soft. Evidence Pack document and custody log white. |
| Takedowns | Payload preview card peach-soft. Partner request deadline card butter-soft. |
| Look-alike Watch | "New today" card blush-soft. Defensive list mint-soft. |
| Seals | Sealed preview well mint-soft. Fake attempts card blush-soft. |
| Public warnings | The phone preview frame peach-soft. |
| Role views board | The four role cards lavender, mint, butter, peach (full). |
| Demo controls | Reset card blush-soft, Triggers card lavender-soft, others white. |
| Count and filter cards (Cases) | The selected one black (#121214, white text), the others white. |

Rules: a tile says where you are, never what the status is; status still needs an icon and a word.
Text on every tile stays dark ink (secondary text on a tile is #3f404b, at least 6.26:1). Multi-state
boards (V12, V20, C34, C35, C26) sit on the peach chrome (--b-frame, #f2e6df) or the lilac-grey ground
(--b-ground, #f5f4f8), never on the old teal frame. The foundations board (Main.dc.html) shows all of this.

## 4. Shells (copy these exactly)

Verify, phone (root is 390px wide; on laptops the same screens sit in a centred column up to 1120px with
the bottom navigation moved into the top bar):

```html
<div class="b-root b-root--verify b-phone" dir="ltr" lang="en">
  <header class="b-vtop">
    <div class="b-vtop__title">LOGO Burhan</div>
    <button class="b-btn b-btn--ghost" type="button" lang="ar">العربية</button>
  </header>
  <main class="b-vmain"> ... </main>
  <nav class="b-vnav" aria-label="Main">
    <a class="b-vnav__item is-active" href="V01-Home.dc.html">ICON Home</a>
    <a class="b-vnav__item" href="V02-Check.dc.html">ICON Check</a>
    <a class="b-vnav__item" href="V19-Ask.dc.html">ICON Ask</a>
    <a class="b-vnav__item" href="V17-Directory.dc.html">ICON Directory</a>
  </nav>
</div>
```

Bottom navigation icons (lucide): house, scan-search, message-circle, book-open-check.
Inner screens (result, report, entity) replace the wordmark with a back button (lucide arrow-left with
class b-icon--dir so it mirrors in Arabic) and the screen title.

Command, laptop:

```html
<div class="b-root b-app">
  <aside class="b-side">
    <div class="b-brandrow">LOGO Burhan Command</div>
    <nav class="b-nav" aria-label="Main">
      <a class="b-nav__item is-active" href="C01-Overview.dc.html">ICON Overview</a>
      <a class="b-nav__item" href="C02-Inbox.dc.html">ICON Signal Inbox <span class="b-nav__count">41</span></a>
      <a class="b-nav__item" href="C03-Cases.dc.html">ICON Cases</a>
      <a class="b-nav__item" href="C10-Investigate.dc.html">ICON Investigate a link</a>
      <div class="b-nav__group">Respond</div>
      <a class="b-nav__item" href="C14-Takedown-Center.dc.html">ICON Takedown Center <span class="b-nav__count">0</span></a>
      <a class="b-nav__item" href="C20-Comms-Warnings.dc.html">ICON Public warnings</a>
      <div class="b-nav__group">Prevent</div>
      <a class="b-nav__item" href="C11-Lookalikes.dc.html">ICON Look-alike Watch</a>
      <a class="b-nav__item" href="C12-Registry.dc.html">ICON Official Registry</a>
      <a class="b-nav__item" href="C13-Seals.dc.html">ICON Seals</a>
      <div class="b-nav__group">Reference</div>
      <a class="b-nav__item" href="C15-Data-Sources.dc.html">ICON Data sources</a>
      <a class="b-nav__item" href="C16-Demo-Controls.dc.html">ICON Demo controls</a>
    </nav>
  </aside>
  <div class="b-main">
    <header class="b-top">
      <div class="b-search" style="flex: 0 1 420px">ICON Search cases, domains, codes</div>
      <span class="b-top__spacer"></span>
      <span class="b-demo">Demo environment: simulated data</span>
      <button class="b-persona" type="button"><span class="b-avatar">AH</span> View as: Aisha, Analyst ICON</button>
    </header>
    <section class="b-sheet">
      <div class="b-page">
        <div class="b-titlebar"> <div><h1 class="b-h1">Overview</h1><p class="b-muted">One finding sentence.</p></div> ACTIONS </div>
        ...
      </div>
    </section>
  </div>
</div>
```

Sidebar icons (lucide): layout-dashboard, inbox, folder-search, radar, send, megaphone, scan-eye,
book-check, stamp, database, sliders-horizontal. Role navigation: analyst sees everything above; legal
sees Approvals and Cases (read-only); comms sees Public warnings and Cases (read-only); a partner sees
only "Requests" (their inbox). Command on a phone: the sidebar is hidden behind a menu button in the
48px top bar, tables scroll sideways inside a b-tablewrap, grids collapse to one column, the KPI strip
becomes 2 by 2.

The logo (inline SVG, original): a black rounded square (--b-brand, #121214) holding the Arabic letter ba reduced to
a bowl stroke with one dot beneath it (the first letter of برهان; the dot is the point of proof).

```html
<svg class="b-logo" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="19" fill="#121214"/><path d="M14.5 25.5v3a12.5 12.5 0 0 0 12.5 12.5h10a12.5 12.5 0 0 0 12.5-12.5v-10" fill="none" stroke="#ffffff" stroke-width="6.5" stroke-linecap="round"/><circle cx="32" cy="52" r="4.7" fill="#bec8f9"/></svg>
```

## 5. Screen rules

Verify
- Home leads with the check box ("Check a message or link"), then input-type chips, then three pastel
  action tiles (Check a Burhan code, Ask Burhan, Official Directory; section 3.1). A published warning
  shows as a blush-soft b-banner on top.
- Checking state: a b-steps list of the real pipeline steps (Reading the message, Looking up the
  Registry, Checking the address, Checking known scam reports, Writing the reasons). Each step ticks
  when the server reports it. No timers, no artificial delay: on a fast check it may flash by.
- Result order: verdict card (b-verdict with b-conf), proof block, "N warning signs found" list,
  "Go to the real one" card with source, then actions: Report (primary), Ask Burhan, "I clicked",
  "I paid". Last line: the quiet text link "Was this wrong?".
- Tapping a mark opens a bottom sheet (b-bsheet): category name, one-sentence explanation, the quoted
  fragment in mono, and a Close button.
- "Was this wrong?" opens a sheet with three choices (It is genuine, It is a scam, Something else) and
  an optional note. It sends only the verdict, the choice and the note. The message text is not sent
  unless the user ticks "Include the message so a person can review it". No contact details asked.
- Report: consent text, anonymous toggle on by default, contact field only when anonymous is off,
  then a confirmation with a tracking code in mono and the campaign count ("Report 41 in this campaign").
- Seal check: code input formatted XXXX-XXXX in b-code, optional message. Results reuse the verdict
  card; a valid seal shows the original message from the issuer next to the pasted one.
- Directory entity page: every channel row shows its source and verification date (b-source), or the
  "Demo placeholder" pill.
- Copy: plain words. Say "fake website" and "look-alike address", never "phishing". Never "safe".
  Western digits. No em dashes or en dashes anywhere.

Command
- Every screen has one h1 (24px noun) and one finding sentence under it. One filled primary button.
- Overview: KPI cells as soft pastel tiles (b-kpis: median time to identify, median exposure, open cases, pending
  takedowns) with the reduction against baseline in words and the target (70%, 50%); two charts
  (time to identify and exposure by week, baseline as a dashed grey reference line, target line labelled);
  latest cases list. Baseline note: "Assumed baseline for the demo. To be validated in the pilot."
- Case detail: breadcrumb, title with ref in mono, status pill, severity, owner, then the exposure clock
  card and tabs (Summary, Signals, Investigation, Network Map, Evidence, Takedowns, Timeline).
  AI suggestion box (b-well b-tile--lavender-soft with b-ai label) sits beside separate human decision
  buttons on a white card.
- Investigation: b-steps timeline that grows as events stream in, findings as banners, a "Replayed"
  label in the footer when replayed. The graph grows beside it.
- Network Map: typed nodes (b-node--domain, --infra, --money, --comms, --reports) with shape and
  colour, edge labels, an always-visible legend, a selected-node panel, a timeline slider, and the
  "Take down campaign" action.
- Partner view: the same shell with a one-item sidebar ("Requests"). Request detail shows the fake
  channel in mono, why it is fake, the Evidence Pack hash, the deadline, and four buttons: Received,
  Action taken (primary), Can't act (asks for a reason), Need more info.
- States for every list and panel: empty (b-empty with one helpful sentence and one action), loading
  (b-skel rows), error (b-banner--danger with Retry), and for the engine: "Engine unavailable, showing
  replay".

## 6. Motion (transitions.dev tokens; feedback only, nothing performs an entrance)

| Where | Transition | Tokens |
|---|---|---|
| Bottom sheet and dialogs | modal open and close (scale 0.96, fade) or sheet rise | 250ms open, 150ms close, ease smooth-out |
| Verdict card arriving after the check | texts reveal (blurred rise 12px, stagger 40ms) | 500ms |
| Checking steps, investigation steps | text states swap and step tick (success check stroke) | 150 to 250ms |
| Ask Burhan answers | streaming text (soft cross-blur per word) | 150ms per word |
| Tabs and segmented controls | tabs sliding | 250ms smooth-out |
| Toasts (report sent, takedown sent) | toast open and close | 400ms in, 350ms out |
| Lists loading | skeleton loader and reveal | 400ms |
| Network map nodes arriving | fade and scale from 0.96 | 250ms |
| Exposure timer stopping, status pill change | text swap soft, number pop-in | 150 to 250ms |
| Toggles, checkboxes | toggle, checkbox check | 250ms |

Every motion has a prefers-reduced-motion fallback that keeps the content and drops the travel.

## 7. Right-to-left

- dir and lang are set on the root. All spacing uses logical properties, so layouts mirror by themselves.
- Evidence (b-ev, b-mono, b-code, b-timer) is isolated left-to-right inside Arabic text.
- Directional icons (arrow, chevron) carry b-icon--dir and flip. Check marks and status icons do not.
- Confidence segments and progress bars fill from the reading side.
- Highlight offsets always refer to the original text; marks wrap whole runs, never half a bidi run.
- Arabic copy is a draft until a native speaker reviews it.

## 8. Third-party resources and licences (all free and open source)

| Resource | Use | Licence |
|---|---|---|
| IBM Plex Sans, IBM Plex Sans Arabic, IBM Plex Mono | Typefaces | SIL Open Font License 1.1 |
| lucide icons (lucide-react) | Icons | ISC |
| Next.js, React | App framework | MIT |
| Tailwind CSS, tw-animate-css | Styling utilities | MIT |
| shadcn/ui, Base UI | Accessible primitives | MIT |
| next-intl | Translations | MIT |
| zod | Validation | MIT |
| Recharts | KPI charts | MIT |
| Cytoscape.js | Network map | MIT |
| transitions.dev snippets | Motion CSS | See docs/design/LICENSES.md |

No photographs, illustrations, emblems, or third-party logos are used. The Burhan mark is original.
The verified licence text locations are listed in docs/design/LICENSES.md.
