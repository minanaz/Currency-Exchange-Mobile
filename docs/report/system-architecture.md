# 6. System Architecture

## 6.1. Components and their connections

![Architecture diagram](../diagrams/architecture-diagram.png)

Editable source: `docs/diagrams/architecture-diagram.drawio`

| Component        | Runs on                               | Role                                                                                             | Owns data                                                     |
| ---------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| Mobile app       | Android / iOS phone, Expo Go          | User interface, local cache, offline detection, timeouts, retries, request IDs                   | Read-only copies (cache), pending operations, access token    |
| Wireless segment | Wi-Fi access point / LTE base station | Carries HTTP requests between phone and service; **unreliable**: loss, delay, disconnection      | –                                                             |
| Web service      | Node.js 24 + Express, port 3000       | Authentication, authorisation, validation, business logic, duplicate protection, NBP integration | –                                                             |
| Database         | SQLite file on the server machine     | Permanent storage                                                                                | **Authoritative** users, balances, transactions, stored rates |
| NBP Web API      | api.nbp.pl (public internet)          | Source of current and historical exchange rates                                                  | Authoritative exchange rates                                  |

**Communication path.** Phone -> (Wi-Fi / LTE) -> web service over HTTP with JSON bodies; web service ->
(wired internet) -> NBP API over HTTPS. The phone never accesses the database or the NBP API directly.
During local development and the demonstration the phone and server machine share one Wi-Fi network
and plain HTTP is used; a production deployment would use HTTPS (see section 8).

**Fault injection (test mode only).** For the network-failure tests (6.5) the service can be started
with test settings that add a delay to responses, close the connection after committing an operation
(simulating a lost response), or return a server error. These settings are disabled by default.

## 6.2. Logical data flow

The diagram shows the most important flow of the project: a purchase whose response is lost, and
how the app recovers without performing the purchase twice.

![Data-flow sequence diagram](../diagrams/data-flow-buy-sequence.png)

Editable source: `docs/diagrams/data-flow-buy-sequence.drawio`

1. Before sending, the app creates a `requestId` and saves the operation locally as SENDING.
2. The service checks the request ID, rate and balance, and commits all changes in one transaction.
3. The response is lost in the wireless segment. After 10 s the app shows "Checking status…".
4. When the connection returns, the app asks the service whether `requestId` exists:
   - **found** → the server had committed it; the app shows success, nothing is repeated;
   - **not found** → the server never received it; the app resends the **same** request, which is
     executed exactly once.

Other flows:

- **Reading rates:** app -> `GET /api/rates` -> RateService returns the stored table if it is younger
  than 15 min, otherwise fetches from NBP and stores it. If NBP fails, the last stored table is
  returned with its date.
- **Offline:** no requests are sent; the app shows cached data with the time it was obtained and
  disables top-up, buy and sell.

## 6.3. Communication policies

| Policy                  | Value                                                                                | Requirement |
| ----------------------- | ------------------------------------------------------------------------------------ | ----------- |
| Format                  | JSON over HTTP, UTF-8                                                                | –           |
| Authentication          | `Authorization: Bearer <token>`, token valid 24 h                                    | N15         |
| App → service timeout   | 10 s                                                                                 | N2          |
| Service → NBP timeout   | 5 s                                                                                  | N2          |
| Read retries            | 2 retries after 1 s and 3 s; only on timeout, network error or 5xx                   | N3          |
| Data-changing retries   | same `requestId`, after 2 s, 5 s, 10 s; status check first                           | N4, N5      |
| Cache refresh           | on app open, on return to foreground, when data is older than 15 min                 | N11         |
| Reconnection            | resolve pending operations first, then refresh all data                              | F17, N12    |
| Offline vs. server down | `isOnline` from the device network state; `isServerReachable` from `GET /api/health` | F13         |

## 6.4. API outline

All paths start with `/api`. 🔒 = requires a valid token.

| Method  | Path                                  | Request body / parameters                              | Success response                                                                | Main errors                                   |
| ------- | ------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------- | --------------------------------------------- |
| GET     | `/health`                             | –                                                      | 200 `{status: "ok"}`                                                            | –                                             |
| POST    | `/auth/register`                      | `{email, password}`                                    | 201 `{userId}`                                                                  | 400 VALIDATION_ERROR, 409 EMAIL_TAKEN         |
| POST    | `/auth/login`                         | `{email, password}`                                    | 200 `{token, expiresAt}`                                                        | 401 INVALID_CREDENTIALS                       |
| GET     | `/rates`                              | –                                                      | 200 `{tableNumber, effectiveDate, fetchedAt, source, rates: [{code, midRate}]}` | 503 RATES_UNAVAILABLE                         |
| GET     | `/rates/:code/history`                | `?days=7\|30\|90`                                      | 200 `{code, points: [{date, midRate}]}`                                         | 400, 503                                      |
| GET 🔒  | `/wallet`                             | –                                                      | 200 `{balances: [{currencyCode, amountMinor}], serverTime}`                     | 401                                           |
| GET 🔒  | `/transactions`                       | `?limit=50`                                            | 200 `{transactions: […], serverTime}`                                           | 401                                           |
| GET 🔒  | `/transactions/by-request/:requestId` | –                                                      | 200 `{transaction}`                                                             | 404 NOT_FOUND                                 |
| POST 🔒 | `/wallet/top-up`                      | `{requestId, amountMinor}`                             | 201 `{transaction, balances}`                                                   | 400, 401                                      |
| POST 🔒 | `/exchange/buy`                       | `{requestId, currencyCode, amountMinor, expectedRate}` | 201 `{transaction, balances}`                                                   | 400, 409 RATE_CHANGED, 422 INSUFFICIENT_FUNDS |
| POST 🔒 | `/exchange/sell`                      | `{requestId, currencyCode, amountMinor, expectedRate}` | 201 `{transaction, balances}`                                                   | 400, 409 RATE_CHANGED, 422 INSUFFICIENT_FUNDS |

**Repeated requests.** If a POST arrives with a `requestId` that already exists for this user, the
service performs nothing and returns **200** with the original transaction and
`"replayed": true`. If the same `requestId` arrives with different content (e.g. another amount), the
service returns **409 REQUEST_ID_REUSED**.

**Error format.** All errors use one structure:
`{"error": {"code": "INSUFFICIENT_FUNDS", "message": "Not enough PLN for this purchase."}}`

## 6.5. Network-failure scenarios

Expected behaviour defined at design time. The _Observed result_ and _Evidence_ columns are
completed during testing (milestone M3).

| ID  | Scenario                                                                 | How it is reproduced                                                          | Expected result                                                                                                                | Observed result | Evidence |
| --- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------- | -------- |
| S1  | No connection before a read                                              | Airplane mode, open Rates / Wallet                                            | Offline banner; cached data with "last updated" time; no error popup                                                           |                 |          |
| S2  | No connection before a data-changing request                             | Airplane mode, open Buy                                                       | Buy / Sell / Top-up disabled with explanation; nothing sent                                                                    |                 |          |
| S3  | Connection lost after submitting – **server never received** the request | Airplane mode right after tapping Confirm (request does not leave the device) | "Checking status…"; after reconnection status check returns 404, request resent with same `requestId`; exactly one transaction |                 |          |
| S4  | Connection lost after submitting – **server committed, response lost**   | Fault injection: service closes the connection after COMMIT                   | "Checking status…"; after reconnection status check returns 200; no second transaction; balances correct                       |                 |          |
| S5  | Timeout on a read                                                        | Fault injection: 15 s delay on `/rates`                                       | Request aborted after 10 s, retried twice; cached data stays visible; message "Server not responding"                          |                 |          |
| S6  | Timeout on a data-changing request                                       | Fault injection: 15 s delay on `/exchange/buy`                                | No success or failure shown; "Checking status…"; resolved by status check; one transaction                                     |                 |          |
| S7  | Slow response under the timeout                                          | Fault injection: 5 s delay                                                    | Loading indicator; normal success; no retry sent                                                                               |                 |          |
| S8  | Read retry succeeds                                                      | Fault injection: first 2 requests to `/rates` return 503                      | Third attempt succeeds; user sees fresh data; 3 requests in server log                                                         |                 |          |
| S9  | Repeated request with the same identity                                  | Send the same POST twice (double tap or test script)                          | One transaction in the database; second response 200 with `replayed: true`                                                     |                 |          |
| S10 | Same request ID, different content                                       | Test script reuses a `requestId` with another amount                          | 409 REQUEST_ID_REUSED; nothing changed                                                                                         |                 |          |
| S11 | Cached display while offline                                             | Load data online, then airplane mode, restart app                             | Cached rates, balances and history shown with their timestamps                                                                 |                 |          |
| S12 | Restored connectivity                                                    | Airplane mode off                                                             | Banner disappears; data refreshed within 5 s                                                                                   |                 |          |
| S13 | Synchronisation of a pending operation after app restart                 | S4, then close the app before reconnecting; reopen online                     | Pending operation found in local storage and resolved; history and balance consistent with server                              |                 |          |
| S14 | Server down while phone is online                                        | Stop the Node.js service                                                      | Message "Server unavailable" (different from "offline"); cached data shown; no false success                                   |                 |          |
| S15 | NBP API unavailable                                                      | Fault injection / disconnect server machine from internet                     | Last stored rates returned with their date; app shows that date                                                                |                 |          |
| S16 | Overlapping requests                                                     | Two buy requests that together exceed the balance, sent at the same time      | One succeeds, the other 422 INSUFFICIENT_FUNDS; balance never negative                                                         |                 |          |
| S17 | Rate changed before confirmation                                         | Test script sends an outdated `expectedRate`                                  | 409 RATE_CHANGED; app shows new rate and asks for confirmation                                                                 |                 |          |
