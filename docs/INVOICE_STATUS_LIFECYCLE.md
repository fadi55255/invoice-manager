# Cycle de vie des statuts de facture

## Statuts

Les factures utilisent six statuts canoniques :

| Statut | Description |
|---|---|
| `draft` | Facture brouillon, modifiable et non encore envoyée. |
| `sent` | Facture envoyée au contact et non soldée. |
| `partially_paid` | Facture avec au moins un paiement enregistré mais dont le solde reste positif. |
| `paid` | Facture entièrement payée. |
| `overdue` | Facture active dont la date d’échéance est antérieure à la date courante et dont le solde est positif. |
| `void` | Facture annulée définitivement. Les données des lignes et paiements sont conservées. |

## Transitions autorisées

| Statut actuel | Prochains statuts autorisés |
|---|---|
| `draft` | `sent`, `void` |
| `sent` | `partially_paid`, `paid`, `overdue`, `void` |
| `partially_paid` | `paid`, `overdue`, `void` |
| `overdue` | `partially_paid`, `paid`, `void` |
| `paid` | Aucun |
| `void` | Aucun |

Toute tentative de transition absente de cette matrice doit être rejetée par le backend avec une erreur `400 INVALID_STATUS_TRANSITION` et un message en français.

## Transitions interdites

- Une facture `paid` ne peut jamais redevenir `overdue`, `void`, `sent`, `draft` ou `partially_paid`.
- Une facture `void` est terminale : elle ne peut pas être modifiée, envoyée, payée, restaurée ou annulée à nouveau.
- Une facture `draft` ne peut pas passer directement à `paid`, `partially_paid` ou `overdue` par une action d’envoi.
- Une facture ne doit pas être marquée comme `overdue` si son solde est nul, quel que soit sa date d’échéance.
- Une modification directe du statut doit être bloquée lorsque le statut cible enfreint la matrice ci-dessus.

## Règles liées aux paiements

Lorsqu’un paiement est enregistré :

1. Si le solde devient égal à zéro, le statut devient `paid`.
2. Sinon, si `due_date < CURRENT_DATE`, le statut reste ou devient `overdue`.
3. Sinon, le statut devient `partially_paid`.

Le calcul du statut doit toujours utiliser la date courante de la base de données et le solde réel de la facture.

## Traitement des factures échues

Une tâche planifiée quotidienne synchronise les factures échues. Elle ne concerne que les factures actives avec les statuts `sent` ou `partially_paid`, une date d’échéance strictement antérieure à la date courante et un solde positif.

Les factures `draft`, `paid` et `void` ne sont jamais mises à jour par cette tâche. À l’envoi d’une facture, celle-ci passe directement à `overdue` si son échéance est déjà dépassée et que son solde est positif ; sinon, elle passe à `sent`.

## Demande d’annulation, approbation et rejet

### Demande

Un utilisateur autorisé peut demander l’annulation d’une facture en fournissant un motif obligatoire d’au moins cinq caractères.

- Une facture déjà `void` ou `paid` ne peut pas faire l’objet d’une demande ou d’une approbation d’annulation.
- Une demande déjà `pending` ne peut pas être créée une seconde fois.
- La demande fixe `void_status = 'pending'`, conserve le statut actif de la facture et sauvegarde l’auteur, la date et le motif.
- Une action `void_requested` est ajoutée à l’historique d’activité.

### Approbation

Un administrateur approuve la demande depuis l’écran de détails.

- Une approbation ne peut être effectuée que pour une demande `pending`, sauf pour une annulation directe par l’administrateur avec un motif obligatoire.
- L’approbation transforme le statut en `void` et finalise les métadonnées d’annulation.
- Les lignes de facture et les paiements existants sont conservés.
- Une action `voided` est ajoutée à l’historique d’activité.

### Rejet

Un administrateur peut rejeter une demande `pending` et ajouter facultativement un motif de rejet.

- Le statut actif de la facture reste inchangé.
- `void_status` passe à `rejected`.
- Une action `void_rejected` est ajoutée à l’historique d’activité.

## Matrice RBAC

| Action | Administrateur | Comptable | Lecteur |
|---|---:|---:|---:|
| Voir les factures | Autorisé | Autorisé | Autorisé |
| Envoyer une facture | Autorisé | Autorisé | Interdit |
| Demander une annulation | Autorisé | Autorisé | Interdit |
| Approuver une annulation | Autorisé | Interdit | Interdit |
| Rejeter une annulation | Autorisé | Interdit | Interdit |
| Modifier ou supprimer une facture | Selon les permissions existantes | Selon les permissions existantes | Interdit |
| Payer une facture | Autorisé | Autorisé | Interdit |

Toute demande d’action passe par `authenticate`, `requireCompany` et la permission appropriée. Les recherches SQL restent limitées à `company_id = req.user.company_id`.
