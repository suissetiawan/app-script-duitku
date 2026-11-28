# Design Rules — Dashboard

Applies to every screen in `dashboard/`. Goal: **minimalist and clean.** Numbers and controls come first, and explanatory text stays out of sight until someone asks for it.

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
2. **Color has meaning.** Neutral by default; red (`destructive`) only for over the limit, over budget, or errors; green only for a positive cash flow or income. No decorative colors.
3. **Numbers use `tabular-nums`.** The main number in a card is the largest element.
4. **Spacing does the separating:** prefer `space-y-*` and `gap-*` over borders. Use at most one `Separator` between groups in a form.
5. **Icons are minimal.** Use them only for actions (↻, ⋯, send) and for ⓘ. Card titles get no icon, except the AI feature (✦) so it stands apart from the computed numbers.
6. **Mobile first.** Everything works at a 390 px width without horizontal scrolling. Tables become lists of cards.
7. **Light and dark themes are both checked** before release.

## 3. Checklist before merging a UI change

- [ ] No new subtitle sentence or text under a field.
- [ ] Explanations sit in ⓘ, or are deleted if they only restate the label.
- [ ] Labels have at most 3 words; empty states fit on one line.
- [ ] Checked at 390 px and on desktop, in light and dark themes, with no console errors.
