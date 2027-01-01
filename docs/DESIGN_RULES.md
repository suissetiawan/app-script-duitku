# Design Rules — Dashboard

Applies to every screen in `dashboard/`. The brand is **Numi** ([BRAND.md](BRAND.md)): *Playful Minimalist — Flat 2D Geometric*. Goal: **minimalist and clean.** Numbers and controls come first, and explanatory text stays out of sight until someone asks for it.

## 1. Text

1. **One title per section or card, without a subtitle.** A subtitle is allowed only when it is **data**, such as a date, a month, or "s.d. tgl 28". An explanatory sentence is never a subtitle.
2. **Explanations go behind an ⓘ icon** (`InfoTip`). The icon sits next to the title or label. It opens on hover on desktop and on tap on mobile.
   - Use ⓘ only when the behavior is not obvious or has a consequence, for example "Nonaktifkan alih-alih menghapus" or "Dikirim ±15 menit".
   - If the explanation only restates the label, delete it instead of moving it into ⓘ.
3. **No helper text under fields.** `Field` turns `hint`/`tip` into ⓘ automatically. Validation rules (PIN format, number ranges) are enforced by the server, and an error appears only when the input is wrong.
4. **Labels are at most 3 words**, for example "Per kategori" (not "Pengeluaran per kategori"), "Jam kirim", or "Kirim laporan harian".
5. **Empty states are a single short line**, for example "Belum ada pengeluaran.", with no explanation and no call to action unless there is a button.
6. **A disclaimer appears at most once, in one short line**, for example "Dibuat AI · cek kembali".
7. **Warnings only when the user has to act**, for example `GATEWAY_URL` being empty. Purely informational notes do not appear.

## 2. Visual

1. **Use the shadcn/ui components** that already exist in `components/ui`. Never use native browser `select`, `dialog`, `alert`, or `confirm`.
2. **Use Numi color tokens only**, never raw Tailwind palette classes like `emerald-700` or `amber-500`. The tokens are defined in `src/index.css` from the brand board:
   - `background` neutral off-white `#FAFBFB` (cards separate by a hairline border), `foreground` Slate, `primary` Blue Gray;
   - `success`, `warning`, `destructive`, and `info` are darkened from the semantic colors so text stays readable in light mode;
   - `brand-sage` and `brand-peach` are for small highlights.
3. **Color has meaning.** Neutral by default.
   - `destructive` only for over the limit, over budget, overdue, or errors. A negative **Selisih** stays neutral.
   - `success` only for a positive cash flow or income.
   - `warning` only for something the user has to act on.
   - No decorative colors.
4. **Typography.** Use Plus Jakarta Sans (`font-heading`) for the logo and titles, and Inter for body text and numbers. Avoid extra weights and sizes.
5. **Numbers use `tabular-nums` and compact display (`RupiahText`).** The main number in a card is the largest element.
   - Type scale, the same on every screen size: **24px** hero number and page title, **16px** card title, **14px** row text, **12px** secondary text. No other sizes. Exceptions: on phones the page title is 16px, and KPI values are 16px where three columns are narrow.
   - Every card has one hero number at most, and no card uses a bigger hero than the others.
   - Display amounts `>= Rp100.000` use Indonesian compact notation via `RupiahText` / `formatCompactRupiah`: ratusan ribu read whole `rb` (`Rp216 rb`), larger amounts use `jt`, `M`, `T` with up to 2 decimals (`Rp1,25 jt`). Amounts below `Rp100.000` stay exact (`Rp66.000`). Inputs, confirmations, and aria labels always use the exact amount.
   - Never add underlines or extra visual marks under numbers; hovering (desktop) or tapping (mobile) a compacted amount opens a popover with the exact Rupiah (`formatRupiah`), similar to YouTube counters.
   - Form inputs and destructive confirmation dialogs (such as reversal confirmation) keep exact digits/Rupiah.
6. **Spacing does the separating:** prefer `space-y-*` and `gap-*` over borders. Use at most one `Separator` between groups in a form.
7. **Icons are minimal.** Use them only for actions (↻, ⋯, send) and for ⓘ. Card titles get no icon, except the AI feature (✦) so it stands apart from the computed numbers. Exceptions chosen by the product owner: the three KPI values and the Coffee Corner stats in its dialog carry a small muted icon so they scan at a glance.
8. **Mobile first.** Everything works at a 390 px width without horizontal scrolling. Tables become lists below `lg`. On phones, **Coffee Corner**, **Tagihan kartu** and **Per rekening** form a swipeable carousel (`HomeCarousel`): one full-width card per view with pager dots. Never squeeze two cards side by side to save height. From `sm` up they are a normal grid.
9. **Light and dark themes are both checked** before release.
10. **Mascot sparingly** (`NumiMascot` in `components/brand.tsx`).
    - Use it only on the splash screen, the login screen, the error screen, empty states, and the one **Coffee Corner** card on the home page (mood `coffee`, a deliberate exception chosen by the product owner).
    - Never put it in any other card with numbers, in reports, or in every response.
    - Available moods: `happy`, `thinking`, `sad`, `coffee`.
11. **Logo** is the lowercase wordmark `numi.` with a peach dot (`NumiLogo`). Do not recolor it or add symbols.
12. **Coffee Corner palette** (exception chosen by the product owner): the Coffee Corner card alone uses the warm `coffee-*` tokens (`coffee-cream` surface, `coffee-foam` chip/track/dividers, `coffee-latte` progress and icons, `coffee-mocha` chip text). The card shows today's coffee, its daily budget bar and the mascot; the stats and ⓘ live in its dialog. No other card uses these tokens.
13. **Tagihan kartu** status chip: muted while the bill is far off, `warning` when due in 0–3 days (the owner has to act), `destructive` once overdue, and primary when paid (`success` stays reserved for positive cash flow). The card shows the remaining bill, its due date, a bar for the part already paid, and the spending of the running cycle; the rest is in its dialog. The due countdown reads "Besok", "3 hari lagi", "Lewat 2 hari".
    The arrow opens **Kartu kamu** with the most urgent card in front. Up to four overlapping surfaces use Numi colors to distinguish accounts. Tap the front card or swipe left/up for next and right/down for previous. Tapping a compact amount reveals the exact amount. A trackpad scroll over the stack advances once per gesture. Exposed names and dots select cards directly. Scroll outside the stack to read the bill. Transaksi kartu filters transactions by the selected account.
14. **Version label**: the release tag (`v1.7.1`, or `staging main@sha` on staging) is shown as small muted text at the bottom of the account menu and under the PIN keypad. It is baked in at build time from the deploy script; a local build shows `dev`.
15. **Per rekening**: one stacked bar with the three largest accounts and "Lainnya" as shares of spending. A red icon marks an account over its budget. The dialog lists every account with its budget status: "On track" muted, "Perlu dijaga" `warning`, "Lewat" `destructive`. Tapping a row opens the account detail, which links to its transactions.
16. **Kategori**: spending and budget share one card. The bar is always budget used, so a category without a budget has no bar. Tapping a row opens **Transaksi** filtered to it.
17. **Details behind one arrow.** A card answers one question; everything secondary opens from the arrow in its title row (`OpenableHeader` and `DetailDialog`).
18. **Navigation**: Ringkasan, Transaksi, Utang, Laporan. **Pengaturan** is in the desktop header and, on phones, in the account menu. Ringkasan shows the 5 latest transactions; search and filters live on the Transaksi page. The savings rate lives in Laporan.
19. **Page heading** (`PageHeading`): one title with the page's main control on the same row.
20. **Utang**: three neutral totals in one card. A row shows the name, what is left, the kind and description, and one status ("Lewat tempo" is the only red one). Payments and actions open from the row.
21. **Laporan**: categories follow the Kategori card (the bar is the daily limit or budget used); shares and changes are in its dialog. ▲▼ changes are neutral, because a rise is information and not a warning. The Review AI card shows the summary; highlights and suggestions open from the arrow.
22. **Pengaturan**: tabs from `sm` up, one dropdown on phones. A list row (`EditRow`) shows the name and one line of facts, and the whole row opens the form; aliases, keywords and notes appear only there. Fields that depend on a switch are hidden while it is off.
23. **Dialogs**: never taller than the screen; the dialog scrolls and its buttons stay in view. Phones show the buttons side by side at full width. In a form, the amount is the largest field (`RupiahInput`) and shows exact digits.
24. **Loading, empty and failed are different.** Loading shows skeletons, empty shows one short line, and a page that could not load shows `LoadError` with "Coba lagi". A failed load never shows Rp0.
25. **Pinch zoom is off on purpose** (`index.html`), chosen by the product owner so the PWA feels like an app. Do not report or change it.

26. **Splash** (`index.html`, `lib/splash.ts`): mascot and wordmark only, on the page background. The note rises out of the wallet and the sparkles light up (1.7 s, skipped with reduced motion); when that has played and the app has rendered, the mascot lifts and fades first, then the background fades into the page (0.7 s in total). No tagline, spinner or progress bar. After 10 s it offers "Muat ulang". Page data still loads behind skeletons, not behind the splash. The installed iPhone app shows `public/splash/*.png` first (the animation's first frame, light only, because iOS cannot read the saved theme); redo them when the mascot, the wordmark or this layout changes. Android builds its own from the manifest.

## 2a. Copy (UI and bot)

Card faces use transparent logos without a chip. The default “Ikuti logo” uses issuer-specific color tokens with a slate fallback. Existing manual colors remain selectable.

In Pengaturan → Rekening, Desain kartu controls the face preview and wallet. Active bank and e-wallet accounts opt in through the switch. Credit cards always appear. The owner selects the issuer, network and contactless mark. Logos use the locally bundled [idn-finlogos collection by Hafidz Noor Fauzi](https://github.com/hafidznoor/idn-finlogos) under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). Marks belong to their respective owners.

Three principles: **Simple** (card titles of 2–4 words), **Friendly** (everyday language, not technical finance terms), **Informative** (extra text only when it helps). Do not shorten terms until they lose context. Identity: *Calm finance, little joys.* (see BRAND.md §2.2).

Follow the tone of voice in [BRAND.md §2](BRAND.md#2-brand-personality):

- address the user as "kamu", never "Anda";
- keep it short and friendly, and celebrate without exaggerating;
- never blame the user, for example avoid "boros", "gagal", or "tidak terkendali";
- use emoji sparingly, from the brand set: 👋 ✨ 👀 💰 🎯 📊 🌱;
- use 👀 for things that need attention instead of ⚠️, except for system or configuration errors.

## 3. Checklist before merging a UI change

- [ ] No new subtitle sentence or text under a field.
- [ ] Explanations sit in ⓘ, or are deleted if they only restate the label.
- [ ] Labels have at most 3 words; empty states fit on one line.
- [ ] Compact cards show only the key number; percentages and breakdowns live in the card's detail dialog.
- [ ] Only Numi color tokens; copy uses "kamu" and the brand tone.
- [ ] Checked at 390 px and on desktop, in light and dark themes, with no console errors.
