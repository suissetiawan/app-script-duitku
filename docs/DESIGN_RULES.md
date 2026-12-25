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
   - `background` Cream, `foreground` Slate, `primary` Blue Gray;
   - `success`, `warning`, `destructive`, and `info` are darkened from the semantic colors so text stays readable in light mode;
   - `brand-sage` and `brand-peach` are for small highlights.
3. **Color has meaning.** Neutral by default.
   - `destructive` only for over the limit, over budget, or errors.
   - `success` only for a positive cash flow or income.
   - `warning` only for something the user has to act on.
   - No decorative colors.
4. **Typography.** Use Plus Jakarta Sans (`font-heading`) for the logo and titles, and Inter for body text and numbers. Avoid extra weights and sizes.
5. **Numbers use `tabular-nums` and compact display (`RupiahText`).** The main number in a card is the largest element.
   - Type scale on the home page (phone → `sm` and up): hero number `text-2xl` (24px, semibold) on every card; card title 16 → 14px; row text 15 → 14px; secondary/meta text 13 → 12px; KPI values 14 → 16 → 18px (`lg`). No card uses a bigger hero than the others (Coffee Corner included).
   - Exception: the split **Hari ini | Pace periode** card is compact on phones (two narrow columns): title 14px, hero `text-xl` (20px), meta 12px, tighter padding, and Pace hides the budget % (the bar shows it). Both columns keep the same shape (title → 12px caption → hero → one line) so captions and heroes line up.
   - Display amounts `>= Rp100.000` use Indonesian compact notation via `RupiahText` / `formatCompactRupiah`: ratusan ribu read whole `rb` (`Rp216 rb`), larger amounts use `jt`, `M`, `T` with up to 2 decimals (`Rp1,25 jt`). Amounts below `Rp100.000` stay exact (`Rp66.000`). Inputs, confirmations, and aria labels always use the exact amount.
   - Never add underlines or extra visual marks under numbers; hovering (desktop) or tapping (mobile) a compacted amount opens a popover with the exact Rupiah (`formatRupiah`), similar to YouTube counters.
   - Form inputs and destructive confirmation dialogs (such as reversal confirmation) keep exact digits/Rupiah.
6. **Spacing does the separating:** prefer `space-y-*` and `gap-*` over borders. Use at most one `Separator` between groups in a form.
7. **Icons are minimal.** Use them only for actions (↻, ⋯, send) and for ⓘ. Card titles get no icon, except the AI feature (✦) so it stands apart from the computed numbers. Exceptions chosen by the product owner: the four KPI tiles and the three Coffee Corner stats carry a small muted icon so they scan at a glance.
8. **Mobile first.** Everything works at a 390 px width without horizontal scrolling. Tables become lists of cards.
9. **Light and dark themes are both checked** before release.
10. **Mascot sparingly** (`NumiMascot` in `components/brand.tsx`).
    - Use it only on the login screen, the error screen, empty states, and the one **Coffee Corner** card on the home page (mood `coffee`, a deliberate exception chosen by the product owner).
    - Never put it in any other card with numbers, in reports, or in every response.
    - Available moods: `happy`, `thinking`, `sad`, `coffee`.
11. **Logo** is the lowercase wordmark `numi.` with a peach dot (`NumiLogo`). Do not recolor it or add symbols.
12. **Coffee Corner palette** (exception chosen by the product owner): the Coffee Corner card alone uses the warm `coffee-*` tokens (`coffee-cream` surface, `coffee-foam` chip/track/dividers, `coffee-latte` progress and icons, `coffee-mocha` chip text) and carries one short mood line under its title ("Sedikit kopi, mood lebih baik ☕"). No other card uses these tokens or a subtitle.
13. **Tagihan kartu** status chip: muted while the bill is far off, `warning` when due in 0–3 days (the owner has to act), `destructive` once overdue, and primary when paid (`success` stays reserved for positive cash flow). Amounts and dates always show; the due countdown reads "Besok", "3 hari lagi", "Lewat 2 hari".
14. **Version label**: the release tag (`v1.7.1`, or `staging main@sha` on staging) is shown as small muted text at the bottom of the account menu and under the PIN keypad. It is baked in at build time from the deploy script; a local build shows `dev`.
15. **Per rekening**: the bar is always the account's share of spending. Budget status is a text line under it: "On track" muted, "Perlu dijaga" `warning`, "Lewat" `destructive`. Tapping a row opens the account detail, which holds the transaction filter.

## 2a. Copy (UI and bot)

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
- [ ] Compact cards show only the key number; percentages and breakdowns live in the **Lihat semua** dialog (Anggaran, Per rekening).
- [ ] Only Numi color tokens; copy uses "kamu" and the brand tone.
- [ ] Checked at 390 px and on desktop, in light and dark themes, with no console errors.
