---
name: Public moderation and private attachments
description: Keep AI safety assessment on intended public material, not encrypted agreements or private order/chat PDFs.
---

Public-content safeguards must fail closed without decrypting private
communications or submitting private attachments to an AI provider.

**Why:** Private agreement uploads use a PDF content type even after encryption.
Treating every PDF upload as public both rejects valid ciphertext as an invalid
document and violates the distinction between public publishing and private
communications. The existing privacy promises still apply during moderation.

**How to apply:** Determine intended visibility at the upload caller, not from
MIME type or filename. Public documents need assessment before upload; private
encrypted attachments must remain private. This exception never grants approval
to display that same URL publicly: public-event ingestion and reads still assess
the material they would expose.
