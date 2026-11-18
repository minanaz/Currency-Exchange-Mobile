## 4.2. Class Diagram

![Class diagram](../diagrams/class-diagram.png)

Editable source: `docs/diagrams/class-diagram.drawio`

The diagram shows the logical structure of both sides of the system. The mobile app and the
web service communicate only through HTTP requests with JSON bodies, sent over the
unreliable wireless segment (Wi-Fi / LTE).

### Mobile app (React Native + Expo)

| Class | Responsibility |
|---|---|
| AuthProvider «context» | Holds the logged-in state and token; registration, login, logout. |
| RatesProvider «context» | Loads current and historical rates; knows whether the shown data is from cache and when it was obtained. |
| WalletProvider «context» | Loads balances and history; starts top-up, buy and sell operations. |
| ApiClient | Single place for all HTTP communication: 10 s timeout, automatic retry of reads (1 s, 3 s), resending of data-changing requests with the same request ID (2 s, 5 s, 10 s). |
| CacheStore / CachedEntry | Local storage (AsyncStorage) of the last received data together with `fetchedAt`. |
| PendingOperationStore / PendingOperation | Persists every data-changing operation with its `requestId` and status until the server confirms the result, so an uncertain operation survives an app restart. |
| OperationStatus «enumeration» | SENDING → COMPLETED / FAILED, or CHECKING_STATUS when no response arrived. |
| ConnectivityMonitor | Detects online/offline changes (NetInfo) and whether the server itself is reachable (`GET /api/health`), and notifies listeners. |
| SyncManager | On reconnection: first resolves pending operations, then refreshes balances, history and rates. |

### Web service (Node.js + Express)

| Class | Responsibility |
|---|---|
| AuthController, RatesController, WalletController «controller» | Receive HTTP requests, read parameters, return JSON responses and HTTP status codes. |
| AuthMiddleware «middleware» | Verifies the access token on protected routes and identifies the user. |
| AuthService | Registration (bcrypt password hash) and login (issues a token valid for 24 h). |
| RateService | Returns rates, using the stored copy when it is fresh (≤ 15 min) and calling NBP otherwise. |
| NbpClient | Calls the NBP API with a 5 s timeout. |
| ExchangeService | Business logic of top-up, buy and sell: validation, rate check, duplicate detection by `requestId`, and balance update in one database transaction. `findByRequestId` also answers the app's status check for an uncertain operation. |
| Database | Wrapper around SQLite; `runInTransaction` guarantees all-or-nothing changes. |

### Domain model

| Class | Description |
|---|---|
| User | Account: email and password hash. |
| WalletBalance | Balance of one currency for one user, in minor units (grosze, cents). |
| Transaction | One completed operation; `requestId` is unique per user and enables duplicate protection. |
| ExchangeRate | Stored NBP average rate with table number and effective date. |
| TransactionType «enumeration» | TOP_UP, BUY, SELL. |

### Relationships

- Dashed arrows are **dependencies** ("uses"): e.g. WalletController uses ExchangeService.
- Filled diamonds are **composition**: CacheStore owns its CachedEntry objects and
  PendingOperationStore owns its PendingOperation objects (1 to 0..*).
- User has 0..* WalletBalance records and 0..* Transaction records.
