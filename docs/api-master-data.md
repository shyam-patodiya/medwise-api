# Master data API, for the frontend adapters

Base `/api/v1`. Every call needs `Authorization: Bearer <token>` and a chosen store. Full shapes are in Swagger at `/api/docs`.

| Operation | Call | Right |
| --- | --- | --- |
| suppliers.list | `GET /suppliers` | purchase.view |
| suppliers.create, update | `POST /suppliers`, `PUT /suppliers/:id` | purchase.create, edit |
| suppliers.setActive | `PUT /suppliers/:id/status` `{active}` | purchase.deactivate |
| doctors.list | `GET /doctors` | opd.view, billing.create or catalogue.view |
| doctors.save | `POST /doctors`, `PUT /doctors/:id` | billing.create |
| doctors.setActive | `PUT /doctors/:id/status` `{active}` | billing.create |
| doctors.setSchedule | `PUT /doctors/:id/schedule` `{schedule}`, for the chosen store | opd.edit and users.view |
| patients.list, get | `GET /patients`, `GET /patients/:id` | billing.view or opd.view |
| patients.save | `POST /patients`, `PUT /patients/:id` | billing.create; a new one also opd.create |
| catalogue.list | `GET /medicines?schedule=&type=` | catalogue.view |
| catalogue.create, update | `POST /medicines`, `PUT /medicines/:id` | catalogue.create, edit |
| catalogue.setActive | `PUT /medicines/:id/status` `{active}` | catalogue.deactivate |

## Differences from the sample service

- A list takes `sortKey` and `sortDirection`, not `sort {key, direction}`, and no `storeId`: the server uses the chosen store.
- A save sends the whole form, without `id`. Schedules are saved on their own.
- An error has one `field`, not `fieldErrors`. `code` is `VALIDATION`, `DUPLICATE`, `NOT_FOUND` or `NO_PERMISSION`.
- `dues`, `storeCredit` and `creditHere` of a patient are 0 until billing is built.
- A patient is one for each phone number.
- Not built: patient portal status, patient bills, catalogue import.

## Sample reply

`GET /api/v1/suppliers?search=kiran&page=1&pageSize=10`

```json
{
  "items": [
    {
      "id": "0199f000-0000-7000-8000-000000000001",
      "name": "Kiran Distributors",
      "gstin": "27ABCDE1234F1Z5",
      "contact": "Kiran",
      "phone": "9890000001",
      "address": "1 Market Road",
      "city": "Pune",
      "paymentTerms": "30 days",
      "active": true
    }
  ],
  "total": 1
}
```

## Audit log

| Operation | Call | Who |
| --- | --- | --- |
| audit.list | `GET /audit-log?type=&userName=&storeId=&from=&to=` | Owner |
| export | `GET /audit-log/export`, CSV with the same filters | Owner |

The reply also has `users`, the names to filter by. There is no `record` call: the server writes every entry.
