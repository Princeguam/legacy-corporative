# Backend email templates

Copy `member-email.ts` and `receipt-email.ts` into your Node.js backend. Each file contains its own function, input types, HTML styles, validation and PNG artwork. Their only import is Node's built-in `Buffer`; they do not depend on the frontend or an email library.

Both functions return `{ to, subject, html, text, attachments }`. Pass that object to your existing mail sender, along with your configured `from` address. **Keep `attachments`**: the original tree logo and repeating watermark use inline PNG attachments referenced by `cid:` in the HTML. The PNG data is stored in the TypeScript files, so there are no separate asset files to deploy.

## General member email

```ts
import { createMemberEmail } from './member-email.js'

const message = createMemberEmail({
  subject: 'A cooperative update',
  title: 'Your next chapter',
  recipientName: 'Samira Yusuf',
  to: 'samira.yusuf@example.com',
  body: [
    'Thank you for being part of Legacy Wealth Cooperatives.',
    'Your next member update will be shared soon.',
  ],
}, { illustrative: true }) // Illustrative example; omit this option for real mail.

// In your backend, using an existing Nodemailer-compatible transporter:
// await transporter.sendMail({ from: configuredSender, ...message })
```

`body` accepts plain text or an array of text paragraphs. Blank lines separate paragraphs; single newlines become line breaks. All supplied text is HTML-escaped, so passing HTML displays that markup as text. For emails that need selective formatting, use `richBody` instead of `body`. Provide exactly one of these properties; supplying both or neither throws a `TypeError`. `subject`, `title`, `recipientName` and `to` must be nonempty single-line strings; `to` accepts one email address.

### Rich member email content

`richBody` is an array of structured blocks. It supports paragraphs, headings, ordered or unordered lists, HTTPS call-to-action buttons, and vertical spacers. Text inside paragraphs, headings and list items is supplied as text nodes, so formatting can be applied to only the required words or phrases. Supported text formatting is `bold`, `italic`, `underline`, and the semantic colors `primary`, `muted`, `success`, and `danger`. Arbitrary HTML and CSS are not accepted.

```ts
const message = createMemberEmail({
  subject: 'Welcome to Legacy Wealth Cooperatives',
  title: 'Welcome to Legacy Wealth Cooperatives',
  recipientName: 'Samira Yusuf',
  to: 'samira.yusuf@example.com',
  richBody: [
    {
      type: 'paragraph',
      content: [
        { type: 'text', value: 'Your membership account has been created successfully.' },
      ],
    },
    {
      type: 'heading',
      content: [
        { type: 'text', value: 'Your login credentials' },
      ],
    },
    {
      type: 'paragraph',
      content: [
        { type: 'text', value: 'Email address: ', bold: true },
        { type: 'text', value: 'samira.yusuf@example.com' },
      ],
    },
    {
      type: 'paragraph',
      content: [
        { type: 'text', value: 'Temporary password: ', bold: true },
        { type: 'text', value: 'TempPassword123', bold: true, color: 'primary' },
      ],
    },
    {
      type: 'paragraph',
      content: [
        { type: 'text', value: 'Please change your temporary password immediately after signing in.', bold: true },
      ],
    },
    {
      type: 'button',
      label: 'Sign in to your account',
      url: 'https://your-domain.example/login',
    },
  ],
})
```

Available block shapes:

- `{ type: 'paragraph', content: EmailTextNode[] }`
- `{ type: 'heading', content: EmailTextNode[] }`
- `{ type: 'list', ordered?: boolean, items: EmailTextNode[][] }`
- `{ type: 'button', label: string, url: string }` — the URL must be absolute HTTPS without embedded credentials.
- `{ type: 'spacer' }`

Each `EmailTextNode` has `type: 'text'` and a nonempty `value`, with optional `bold`, `italic`, `underline`, and `color` properties. Color must be one of `primary`, `muted`, `success`, or `danger`. The HTML renderer escapes every text value and generates only the supported markup with inline email-safe styles. The returned `text` alternative is generated from the same blocks, without visual formatting; buttons appear as their label followed by the URL. Existing plain-text `body` calls continue to work unchanged.

## Contribution payment status emails

`createReceiptEmail` sends a status email for a contribution payment after the backend has recorded the final review decision. It supports two statuses:

- `Completed` — sends a contribution receipt with the confirmed amount and receipt number.
- `Rejected` — sends a payment-status update with the submitted amount and rejection reason. This message is explicitly not a receipt and does not describe the amount as a confirmed contribution.

The function chooses the default subject, title, status label, amount label and explanatory copy from `transaction.status`. You can override `subject`, `title` or `body` when needed. The `body` property accepts plain text or an array of text paragraphs, and all supplied text is escaped.

Both statuses require the bank name and bank account number associated with the payment. The email displays these details instead of a payment reference or payment method. All three date/time fields (`period`, `paidOn` and `reviewedAt`) accept JavaScript `Date` objects, including the `Date` instances returned by Prisma for database `DateTime` fields. Database timestamps are stored in UTC; the template converts them to the configured email timezone, `Africa/Lagos`, when displaying them.

### Confirmed contribution example

```ts
import { createReceiptEmail } from './receipt-email.js'

const message = createReceiptEmail({
  to: 'samira.yusuf@example.com',
  recipientName: 'Samira Yusuf',
  transaction: {
    type: 'Contribution',
    status: 'Completed',
    receiptNumber: 'LWC-RCP-2026-0042',
    amountMinor: 8_000_001, // Illustrative: 80,000.01 NGN, recorded in kobo.
    period: new Date('2026-11-01T00:00:00.000Z'), // Rendered as November 2026 in Africa/Lagos.
    paidOn: new Date('2026-11-17T10:15:00.000Z'), // Displayed in Africa/Lagos.
    reviewedAt: new Date('2026-11-18T08:30:00.000Z'), // Displayed in Africa/Lagos.
    reviewedBy: 'Cooperative administrator',
    bankName: 'First Bank',
    bankAccountNumber: '1234567890',
    description: 'November contribution', // Optional.
  },
}, { illustrative: true }) // Illustrative example; omit this option for real mail.

// Send only after the backend has persisted and authorized the completed decision:
// await transporter.sendMail({ from: configuredSender, ...message })
```

### Rejected contribution example

```ts
const message = createReceiptEmail({
  to: 'samira.yusuf@example.com',
  recipientName: 'Samira Yusuf',
  transaction: {
    type: 'Contribution',
    status: 'Rejected',
    amountMinor: 8_000_001, // Illustrative submitted amount in kobo.
    period: new Date('2026-11-01T00:00:00.000Z'), // Rendered as November 2026 in Africa/Lagos.
    paidOn: new Date('2026-11-17T10:15:00.000Z'), // Displayed in Africa/Lagos.
    reviewedAt: new Date('2026-11-18T08:30:00.000Z'), // Displayed in Africa/Lagos.
    reviewedBy: 'Cooperative administrator',
    rejectionReason: 'The payment could not be verified.',
    bankName: 'First Bank',
    bankAccountNumber: '1234567890',
    description: 'November contribution', // Optional.
  },
})

// Send only after the backend has persisted and authorized the rejected decision:
// await transporter.sendMail({ from: configuredSender, ...message })
```

The `transaction` object uses the saved contribution-payment details. It does not require internal `transactionId` or `memberId` fields, nor does it accept `paymentReference` or `paymentMethod`. `bankName`, `bankAccountNumber`, `period`, `paidOn`, `reviewedAt` and `reviewedBy` are required for both statuses. `receiptNumber` is included only for a completed payment and is required for that status. A rejected payment must include a nonempty `rejectionReason`.

The function rejects non-contribution records, statuses other than `Completed` or `Rejected`, missing required details, invalid dates, and nonpositive or imprecise amounts. These input checks do not perform server authorization, persist the review decision or prevent duplicate sending; those responsibilities belong to the backend's payment-review workflow.

`amountMinor` is an exact integer number or `bigint` in NGN kobo. Unsafe JavaScript numbers are rejected. `period`, `paidOn` and `reviewedAt` must each be valid JavaScript `Date` objects; pass the `Date` values returned by Prisma directly rather than converting them to strings. Invalid dates are rejected. The contribution period is displayed as a full month name and four-digit year (for example, `November 2026`). The payment date is displayed as a local calendar date, while the review date includes the local time and timezone abbreviation. All date/time formatting uses `Africa/Lagos`, so UTC timestamps from the database are converted to West Africa Time for display. The review datetime cannot precede the payment datetime. Money is formatted with `Intl.NumberFormat`, including a full currency name.

## Email rendering

The HTML uses presentation tables, inline styles, a fluid 600px layout, normal PNG images, Outlook conditional markup and system-font fallbacks. Both templates preserve the supplied tree and the watermark pattern from `resources/temp.png`. Inter falls back to Arial/Helvetica; IBM Plex Mono falls back to Courier. Essential content remains live text, with a plain-text alternative, when a client blocks images or styles.

If your sending service uses hosted images instead of inline attachments, supply public absolute HTTPS URLs in the optional second argument. Each image can be overridden independently:

```ts
const options = {
  images: {
    logo: 'https://your-domain.example/brand/legacy-tree.png',
    watermark: 'https://your-domain.example/brand/tree-watermark.png',
  },
}
// createMemberEmail(input, options) or createReceiptEmail(input, options)
```

Export the built-in PNG buffers from a generated message if you need the exact artwork for hosting. Overridden images are omitted from `attachments`. HTML data URLs, SVG and CSS background images are not used in sent messages. Messages over 90,000 HTML bytes throw a `RangeError` to leave headroom below Gmail's clipping threshold; shorten the supplied text before retrying.

The templates are designed for Gmail, Outlook and Apple Mail. Actual inbox rendering has not been verified; image blocking, automatic dark-mode recolouring, fonts and rounded corners vary by client. Test a message with your sender in those inboxes before production use.
