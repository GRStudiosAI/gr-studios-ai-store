# Security Specification for GR Studios AI Media

## Data Invariants
1. A User profile must match the authenticated user's ID and contain required identity fields.
2. A Post must have a valid authorId matching the creator's ID.
3. A Chat Message must have a valid senderId matching the sender's ID.
4. All timestamps must be server-generated.
5. IDs must be sanitized (isValidId).

## The Dirty Dozen Payloads
1. **Identity Spoofing (Post)**: Create a post with `authorId` of another user.
2. **State Shortcutting (Likes)**: Arbitrarily increase likes count on a post without a like action.
3. **Resource Poisoning (User)**: Inject 1MB string into `displayName`.
4. **Unauthenticated Read**: Attempt to list `messages` without being signed in.
5. **Unauthorized Update (User)**: Change another user's `reputation`.
6. **Immutable Field Write (Post)**: Attempt to change `createdAt` on update.
7. **Phantom Message**: Create a message with a future timestamp or client timestamp.
8. **Shadow Field injection**: Add `isAdmin: true` to a user profile during creation.
9. **Orphaned Message**: Create a message with a non-existent `senderId` (though we check auth.uid).
10. **PII Leak**: Attempt to read private user details (if we had a private collection).
11. **Denial of Wallet**: Send a payload with 10,000 keys.
12. **Malicious ID**: Attempt to create a document with an ID containing malicious characters.

## Security Rule Verification Logic
- `isValidId()` blocks payload 12.
- `req.auth.uid` comparison blocks payloads 1, 5, 9.
- `size()` checks block payload 3.
- `isSignedIn()` blocks payload 4.
- `affectedKeys().hasOnly()` blocks payloads 2, 8.
- `request.time` comparison blocks payload 7.
- `data.keys().size()` blocks payload 11.
