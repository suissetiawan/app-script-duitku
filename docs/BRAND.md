# NUMI — Brand Guideline v1.0

**Tagline:** Your friendly money companion.  
**Product:** Conversational Personal Finance Assistant  
**Version:** 1.0  
**Status:** Brand Direction Selected — applied in v1.3.0

Visual reference: [brand/numi-brand-board.png](brand/numi-brand-board.png). Assets: [brand/numi-mascot.svg](brand/numi-mascot.svg), [brand/numi-app-icon.png](brand/numi-app-icon.png) (1024 px, for the Slack app icon).

---

## 1. Brand Overview

### 1.1 Brand Name

**Numi**

Numi is a friendly personal finance assistant that helps people record, understand, and manage their everyday finances through natural conversation.

The name is intentionally short, approachable, and easy to pronounce in both Indonesian and English.

### 1.2 Tagline

**Primary:** Your friendly money companion.

**Supporting message:** Make money feel simple.

**Language identity:** Calm finance, little joys. Finance stays easy to understand, while personal touches such as Coffee Corner stay playful.

### 1.3 Brand Positioning

Numi is a conversational personal finance companion that makes everyday money management easier, more understandable, and less intimidating.

Numi is not just an expense tracker. It helps users understand their financial habits and make better everyday financial decisions.

### 1.4 Brand Promise

"Numi makes managing money feel less complicated."

Numi helps users:
- Record transactions naturally.
- Understand spending habits.
- Monitor budgets and account balances.
- Review financial progress.
- Receive practical, data-grounded insights.

---

## 2. Brand Personality

### 2.1 Core Personality

| Attribute | Description |
|---|---|
| Friendly | Approachable and easy to talk to |
| Helpful | Focuses on useful actions and solutions |
| Smart | Understands financial context and patterns |
| Supportive | Encourages without judging |
| Simple | Explains financial information clearly |

### 2.2 Communication Principles

Numi should:
1. Sound like a helpful companion, not a bank representative.
2. Use natural Indonesian with occasional English expressions.
3. Be concise and easy to understand.
4. Celebrate progress without exaggeration.
5. Explain financial problems without blaming the user.
6. Give recommendations based on actual financial data.
7. Admit uncertainty when information is incomplete.

#### Copywriting principles (UI)
- **Simple:** card titles are 2–4 words.
- **Friendly:** everyday language over technical finance terms (for example *Selisih* and *Tabungan* instead of *Arus kas bersih* and *Rasio tabungan*).
- **Informative:** extra text only when it helps the reader understand the number.
- Do not shorten a term until it loses its meaning: *Masuk* and *Keluar* keep a clear visual or textual context (icon, filter, or sign).

### 2.3 Tone of Voice

**Preferred:**

- "Sip! Transaksinya sudah tercatat ✨"
- "Budget makanmu mulai menipis, yuk kita cek."
- "Pengeluaran bulan ini sedikit meningkat dibanding bulan lalu."
- "Nice! Kamu berhasil menjaga pengeluaran transport tetap stabil."

**Avoid:**

- "Anda telah berhasil melakukan pencatatan transaksi."
- "Pengeluaran Anda tidak terkendali."
- "Kesalahan: anggaran tidak mencukupi."
- "Anda gagal mencapai target finansial."

### 2.4 Emoji Usage

Use emojis selectively to add personality.

Recommended:
- 👋 Greeting
- ✨ Successful actions
- 👀 Attention or observations
- 💰 Financial summaries
- 🎯 Goals
- 📊 Reports
- 🌱 Progress

Avoid excessive emojis in financial reports, warnings, or large transaction lists.

---

## 3. Visual Identity

### 3.1 Design Direction

**Playful Minimalist — Flat 2D Geometric**

Visual characteristics:
- Simple geometric shapes.
- Rounded corners and soft curves.
- Balanced decorative elements.
- Clean layouts and clear hierarchy.
- Flat illustrations with controlled shading.
- Minimal visual noise.

Strictly avoid:
- 3D mascot or 3D-rendered illustrations.
- Excessive gradients.
- Overly complex illustrations.
- Crowded dashboards.
- Excessive decorative icons.
- Childish cartoon styling.

### 3.2 Color Palette

The palette follows the **brand board**. The first draft of this guideline used a cocoa/cream palette; the brand board replaced it.

| Color | Hex | Usage |
|---|---|---|
| Primary Blue Gray | #58798C | Primary brand color: buttons, progress, focus |
| Sage Green | #B8D6C8 | Positive states and accents |
| Peach | #F2C6A6 | Warm highlights, logo dot, mascot cheeks |
| Cream | #F1F4F5 | Brand background; the dashboard page uses the lighter neutral #FAFBFB |
| Slate | #263746 | Primary text, mascot outline, dark theme |

Semantic colors:

| State | Hex | In the dashboard (text on light background) |
|---|---|---|
| Success | #A8CFA7 | #3F7F55 (darkened for contrast) |
| Warning | #F6B26B | #A8621C |
| Error | #E57373 | #C9534F |
| Info | #7DB4E6 | #3D7DB8 |

In the dark theme, the original semantic colors are used as-is on Slate.

#### Coffee Corner accent
The Coffee Corner card alone uses warm latte tones: cream `#FBF1E6`, foam `#F0DFCD`, latte `#B8957A`, mocha `#7A5540` (dark theme: `#3A2E27`, `#4D3D33`, `#C9A385`, `#E8CDB4`). The mascot's mug there is cream with brown coffee.

#### Color Guidelines

- Cream should dominate the visual experience.
- Blue Gray is the primary brand accent.
- Sage should communicate positive progress, not every success state.
- Peach is used for secondary highlights.
- Slate provides readable contrast.

Do not use every brand color in every component.

The implementation is in `dashboard/src/index.css` (CSS variables) and [DESIGN_RULES.md](DESIGN_RULES.md).

### 3.3 Typography

**Headings:** Plus Jakarta Sans  
**Body:** Inter  
**Numbers:** Inter with tabular numerals enabled.

Typography principles:
- Strong hierarchy.
- Readable financial figures.
- Consistent number alignment.
- Avoid excessive font weights and sizes.

### 3.4 Logo Direction

The logo should be:
- Simple and recognizable.
- Readable at small sizes.
- Suitable for app icons and chat avatars.
- Primarily lowercase: `numi`.

The wordmark should prioritize clean typography over complicated symbols.

Do not make the logo visually compete with the product content.

---

## 4. Mascot Direction

### 4.1 Concept

A small geometric wallet or pouch character representing Numi.

Personality:
- Friendly.
- Calm.
- Helpful.
- Slightly playful.

### 4.2 Illustration Rules

- Flat 2D geometric construction.
- Blue gray body, slate outline, sage money note, peach cheeks (see the brand board).
- Simple facial expressions.
- Minimal details.
- No 3D effects.
- No excessive accessories.

### 4.3 Usage

Use the mascot selectively:
- Welcome screens.
- Empty states.
- Onboarding.
- Savings milestones.
- Friendly reminders.
- The **Coffee Corner** card on the dashboard home (mascot sipping coffee).

Do not include the mascot in every transaction response or financial report.

---

## 5. Product Experience

### 5.1 Product Philosophy

Numi should make financial management feel like a natural conversation.

Users should not need to learn complicated financial terminology or navigate multiple menus just to record a transaction.

### 5.2 Interaction Principles

1. Conversation first.
2. Clear financial information.
3. Minimal steps for common actions.
4. Confirmation before destructive operations.
5. Consistent experience across channels.
6. Useful insights without unnecessary notifications.

### 5.3 Example Interaction

**User:**
> Numi, tadi makan siang 35 ribu.

**Numi:**
> Sip! Transaksinya sudah tercatat ✨
>
> 🍜 Makan siang — Rp35.000  
> Kategori: Makanan  
> Akun: BCA  
>
> Mau cek budget makanmu sekarang?

The account and category should only be populated when known or confirmed. Numi must not silently invent missing transaction details.

---

## 6. Multi-Channel Identity

### 6.1 Supported Channels

- Slack
- Telegram
- Future web dashboard

### 6.2 Command Identity

Primary Slack command:

`/numi` (staging: `/numi-staging`)

Examples:

- `/numi hari`
- `/numi budget`
- `/numi minggu`
- `/numi bulan`
- `/numi review`
- `/numi kopi`
- `/numi tambah` (explains that recording is done by chatting normally)
- `/numi insight` (same as `review`)

The full command list is in [HOW_TO.md §12](HOW_TO.md#perintah-numi-di-slack).

Telegram should use the same command vocabulary and business behavior wherever the platform supports it.

### 6.3 Channel Consistency

All channels must share:
- Brand identity.
- Command definitions.
- Financial business logic.
- Transaction validation.
- AI insight rules.
- Tone of voice.

Only presentation and platform-specific interaction mechanics should differ.

---

## 7. AI Behavior and Trust

Numi must follow strict financial data integrity principles.

### 7.1 Data Accuracy

- Never invent transactions.
- Never invent balances.
- Never fabricate spending totals.
- Use the finance database as the source of truth.
- Distinguish actual data from estimates and forecasts.
- Explain missing or incomplete data.

### 7.2 Financial Recommendations

Recommendations should:
- Be based on recorded financial information.
- Be realistic and actionable.
- Respect user-defined budgets and goals.
- Avoid judgmental or shaming language.
- Clearly communicate assumptions.

### 7.3 Privacy

Financial data is private.

Numi should:
- Never expose one user's financial data to another user.
- Respect channel and account authorization.
- Avoid unnecessarily repeating sensitive financial details.
- Require confirmation for destructive transaction actions.

---

## 8. Brand Application

### 8.1 Slack

- Command: `/numi`
- App display name: Numi
- Friendly concise responses.
- Use Slack Block Kit for structured reports and interactive confirmations.

### 8.2 Telegram

- Bot display name: Numi
- Consistent command vocabulary.
- Use Telegram-native formatting and keyboards.
- Maintain the same business behavior as Slack.

### 8.3 Web Dashboard

- Cream-first visual foundation.
- Blue Gray primary accents.
- Clear financial summaries.
- Simple charts and transaction tables.
- Responsive layouts.
- Mascot used sparingly.

---

## 9. Brand Governance

This guideline is the primary reference for:
- Product UI and UX.
- AI agent instructions.
- Marketing and product communication.
- Slack and Telegram responses.
- Mascot and illustration production.
- Development documentation.

Any proposed visual or communication changes should preserve the core Numi personality.

### 9.1 Naming and Availability

Numi is the selected brand direction, but public launch requires separate verification of:
- Trademark availability in relevant jurisdictions.
- Domain availability.
- Social media username availability.
- Existing fintech and software product conflicts.

Do not assume that a name is legally available based on its appearance in a domain search.

---

## 10. Brand Summary

**NUMI**

Your friendly money companion.

A friendly, smart, and helpful personal finance assistant that makes managing money feel less complicated.

**Core identity:**
- Friendly, not judgmental.
- Smart, not complicated.
- Helpful, not intrusive.
- Playful, not childish.
- Accurate, not speculative.

**Design direction:** Playful Minimalist — Flat 2D Geometric.

**Primary channels:** Slack and Telegram.

**Core principle:** Make money feel simple.