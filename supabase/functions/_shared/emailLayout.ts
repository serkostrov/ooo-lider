/** Универсальная вёрстка писем ООО «Лидер» (table-layout, без «карточных» скруглений). */

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Текст с переводами строк → абзацы HTML. */
export function textToHtmlParagraphs(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: string[] = [];
  let buf: string[] = [];
  const flush = () => {
    if (!buf.length) return;
    const inner = buf.map((l) => escapeHtml(l)).join("<br/>");
    blocks.push(
      `<p style="margin:0 0 14px 0;font-size:14px;line-height:1.5;color:#111111;">${inner}</p>`,
    );
    buf = [];
  };
  for (const line of lines) {
    if (line.trim() === "") flush();
    else buf.push(line);
  }
  flush();
  return blocks.join("") || `<p style="margin:0;font-size:14px;color:#111111;">&nbsp;</p>`;
}

export type LiderEmailOptions = {
  eyebrow?: string;
  bodyHtml?: string;
  bodyText?: string;
  ctaUrl?: string;
  ctaLabel?: string;
  footerNote?: string;
};

/**
 * Деловой шаблон: шапка / тело / подвал, прямые углы, без «saas-карточки».
 */
export function renderLiderEmailHtml(opts: LiderEmailOptions): string {
  const eyebrow = escapeHtml(opts.eyebrow?.trim() || "Уведомление");
  const body =
    opts.bodyHtml?.trim() ||
    textToHtmlParagraphs(opts.bodyText ?? "");
  const footer = escapeHtml(
    opts.footerNote?.trim() ||
      "Автоматическое сообщение системы «Лидер». Отвечать на это письмо не нужно.",
  );
  const ctaUrl = (opts.ctaUrl ?? "").trim();
  const ctaLabel = escapeHtml(opts.ctaLabel?.trim() || "Открыть в системе");
  const cta =
    ctaUrl && /^https?:\/\//i.test(ctaUrl)
      ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0 4px 0;">
          <tr>
            <td style="background:#1a1a1a;">
              <a href="${escapeHtml(ctaUrl)}"
                 style="display:inline-block;padding:11px 18px;font-family:'Times New Roman',Times,serif;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;">
                ${ctaLabel}
              </a>
            </td>
          </tr>
        </table>`
      : "";

  return `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>Лидер</title>
</head>
<body style="margin:0;padding:0;background:#ffffff;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;">
    <tr>
      <td align="center" style="padding:0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;margin:0 auto;border:1px solid #d0d0d0;">

          <!-- HEADER -->
          <tr>
            <td style="padding:18px 24px 14px 24px;border-bottom:3px solid #1a1a1a;background:#f7f7f5;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="font-family:'Times New Roman',Times,serif;font-size:22px;font-weight:700;color:#1a1a1a;letter-spacing:0.04em;">
                    ЛИДЕР
                  </td>
                  <td align="right" style="font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#555555;vertical-align:bottom;">
                    ООО «Лидер»
                  </td>
                </tr>
                <tr>
                  <td colspan="2" style="padding-top:8px;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#333333;text-transform:uppercase;letter-spacing:0.06em;">
                    ${eyebrow}
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- BODY -->
          <tr>
            <td style="padding:28px 24px 24px 24px;font-family:Arial,Helvetica,sans-serif;background:#ffffff;">
              ${body}
              ${cta}
            </td>
          </tr>

          <!-- FOOTER -->
          <tr>
            <td style="padding:14px 24px 18px 24px;border-top:1px solid #d0d0d0;background:#f7f7f5;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.45;color:#666666;">
              ${footer}<br/>
              <span style="color:#888888;">ИНН 9725096659 · crm-ooolider.ru</span>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
