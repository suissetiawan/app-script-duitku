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
   - Display amounts `>= Rp1.000.000` use Indonesian compact notation via `RupiahText` / `formatCompactRupiah` (`jt`, `M`, `T`, and `rb` for smaller compact thresholds), while amounts below `Rp1.000.000` stay exact.
   - Never add underlines or extra visual marks under numbers; hovering (desktop) or tapping (mobile) a compacted amount opens a popover with the exact Rupiah (`formatRupiah`), similar to YouTube counters.
   - Form inputs and destructive confirmation dialogs (such as reversal confirmation) keep exact digits/Rupiah.
6. **Spacing does the separating:** prefer `space-y-*` and `gap-*` over borders. Use at most one `Separator` between groups in a form.
7. **Icons are minimal.** Use them only for actions (↻, ⋯, send) and for ⓘ. Card titles get no icon, except the AI feature (✦) so it stands apart from the computed numbers.
8. **Mobile first.** Everything works at a 390 px width without horizontal scrolling. Tables become lists of cards.
9. **Light and dark themes are both checked** before release.
10. **Mascot sparingly** (`NumiMascot` in `components/brand.tsx`).
    - Use it only on the login screen, the error screen, and empty states.
    - Never put it in cards with numbers, reports, or every response.
    - Available moods: `happy`, `thinking`, `sad`.
11. **Logo** is the lowercase wordmark `numi.` with a peach dot (`NumiLogo`). Do not recolor it or add symbols.

## 2a. Copy (UI and bot)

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
- [ ] Only Numi color tokens; copy uses "kamu" and the brand tone.
- [ ] Checked at 390 px and on desktop, in light and dark themes, with no console errors.
