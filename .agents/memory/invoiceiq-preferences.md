---
name: InvoiceIQ preference persistence
description: Persistence boundaries for InvoiceIQ language, appearance, and notification preferences.
---

InvoiceIQ saves the selected language with the signed-in business profile. Theme and in-app notification display preferences stay in browser storage; they do not configure email or push delivery.

**Why:** Keep the locale consistent with business data while avoiding a database migration or implying that InvoiceIQ sends notifications.

**How to apply:** Keep these preferences browser-local unless the user explicitly asks to sync appearance or notification choices across devices or connect a delivery service.
