# Règles de rappel des factures

## Detection des factures en retard

Une facture est éligible à passer automatiquement au statut `overdue` lorsque toutes les conditions suivantes sont vraies :

- `status IN ('sent', 'partially_paid')`
- `due_date < CURRENT_DATE`
- `balance > 0`

La condition SQL exacte est donc :

```sql
status IN ('sent', 'partially_paid')
AND due_date < CURRENT_DATE
AND balance > 0
```

Les factures `paid`, `draft` et `void` sont strictement exclues de cette detection. Le montant restant est calcule par `balance = total - paid_amount`.

## Calendrier des rappels

Les rappels sont calculés relativement à `due_date`.

| Période | Offset | Libellé français |
|---|---:|---|
| `before_3d` | `-3` | Rappel préventif |
| `on_due` | `0` | Jour d'échéance |
| `after_3d` | `3` | Relance de retard |
| `after_7d` | `7` | Relance de retard |
| `after_15d` | `15` | Relance de retard |

Pour une facture dont l'échéance est `D`, un rappel est planifiable exactement aux dates suivantes :

- `D - 3 jours` : `before_3d`
- `D` : `on_due`
- `D + 3 jours` : `after_3d`
- `D + 7 jours` : `after_7d`
- `D + 15 jours` : `after_15d`

Les autres écarts ne correspondent à aucune période de rappel.

## Éligibilité des factures

Une facture peut recevoir un rappel seulement si :

- `direction = 'vente'`
- `status IN ('sent', 'partially_paid', 'overdue')`
- `balance > 0`

Les factures de statut `draft`, `paid` ou `void` sont strictement bloquees. Les factures d'achat (`direction = 'achat'`) ne sont jamais relancees.

## Prévention des doublons

Chaque periode utilise une unicite sur `(invoice_id, reminder_period)`. Les echeances planifiees sont egalement identifiees par `(company_id, invoice_id, offset_days)`.

Une insertion concurrente ou repetee pour la meme facture et la meme periode ne cree pas une seconde ligne ni un second envoi.

## Gestion des e-mails

- Le destinataire est l'adresse e-mail du contact associe a la facture.
- Si le contact ne possède pas d'adresse e-mail, la création du rappel est autorisée avec `recipient_email = NULL`, puis son statut passe à `skipped`.
- Si le service SMTP n'est pas configuré en environnement de développement, l'e-mail peut être journalisé sans envoi réel.
- Si l'envoi echoue, le rappel conserve un statut `failed` et l'erreur est enregistrée dans `error_message`.
