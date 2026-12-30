# Peer integration

Install the single root runtime dependency `werift@0.29.5`. Import from `src/peer/index.ts`.
The host owns one long-lived PeerOwner per review and one PeerClient per peer handle.
Use separate private state directories. Only local control may call owner operations.
All methods except status and constructors return promises.

```ts
import { PeerOwner, PeerClient } from './src/peer'
const owner = new PeerOwner({
  dir, reviewId,
  handle: (credential: string, command: Command) => execute(credential, command),
  receive: (credential: string, file: {path:string, sha256:string, size:number, mime:string}) =>
    importAsset(credential, file.path, file.mime), // returns Asset
  provide: (credential: string, id: string) => authorizedFilePath(credential, id), // returns string
})
const offer = await owner.invite(credential, 120_000) // ttlMs optional
const client = new PeerClient({dir: peerDir})
const answer = await client.accept(offer) // return immediately, keep process running
await owner.connect(answer) // waits for authenticated channel
await client.ready()
const snapshot = await client.call({op:'snapshot'})
const asset = await client.upload(localPath, mime)
await client.download(asset.id, localDestinationPath)
owner.status() // PeerStatus[]
client.status() // PeerStatus
const renewal = await owner.renew(offer.peerId) // fresh signaling on restart
await owner.connect(await client.accept(renewal))
await owner.revoke(offer.peerId)
await client.close()
await owner.close()
```

Exports include `PeerOffer`, `PeerAnswer`, `PeerStatus`, `PeerOwnerOptions`, `PeerClientOptions`, `PeerError`.
Callbacks can be synchronous or asynchronous. A third argument to handle, receive and
provide is an AbortSignal. Use a scoped authority credential that remains on the owner.
Check grant validity in all callbacks. The authority controls roles, item filtering,
access to asset IDs, and publication. Revoke the grant in the authority as well as closing
the peer. Never expose the local peer admin operations through an incoming Command.

Treat complete SDP signals as confidential. Convey over an authenticated orchestrator route.
Do not log, commit or paste cleartext signals in chat. No binary artifacts belong in signaling.
