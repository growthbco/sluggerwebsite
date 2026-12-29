# Gmail in Slugger Conversations

The owner can open **Conversations → Gmail** at `/admin/texts?tab=gmail`. The team inbox has a shortcut. The only accepted Google account is `apparel@sluggerathletics.com`. Shared design email, SMS and Brevo automation keep their existing routes.

## Connect the site

1. Enable the Gmail API in the Slugger Google Cloud project. Configure an internal Google Workspace OAuth audience for the Slugger organization and add the scopes [gmail.readonly and gmail.send](https://developers.google.com/workspace/gmail/api/auth/scopes). Check Workspace app access controls if the organization requires admin approval.
2. Create a [web application OAuth client](https://developers.google.com/identity/protocols/oauth2/web-server) for Slugger. Register this exact redirect URI in Google.

   `https://sluggerathletics.com/api/admin/gmail/callback`

3. Configure server-only production variables through the hosting provider’s secret manager. Keep them out of git, shell history, screenshots and build output.

   | Variable | Value |
   | --- | --- |
   | `GMAIL_CLIENT_ID` | Google web client ID |
   | `GMAIL_CLIENT_SECRET` | Matching Google client secret |
   | `GMAIL_SESSION_KEY` | An independent random 32-byte key in base64, consistent across instances |
   | `GMAIL_ORIGIN` | Defaults to `https://sluggerathletics.com`. For local development use a separate Google test client and `http://localhost:PORT` with a matching redirect URI. |

4. Deploy, sign into Slugger as the owner, open the canonical site, and select **Connect with Google**. Authorize the two permissions with the apparel account. The owner must complete Google verification. Opening an email leaves Gmail labels and read status untouched.
5. Check the inbox, search a known customer, compare a thread with Gmail, and verify order and design links. Test the reply review without sending a message. Check a staff login has no Gmail tab and the API denies access.

## Behavior and privacy

- The server requests mailbox data on demand. It stores no mailbox copy in Slugger. When the connected owner loads inbox results or opens a thread, an incoming reply after a matching active proof records its date against that design. This pauses proof reminders. The scheduled job has no mailbox access. Use Record outside reply for messages seen elsewhere. Staff review the inbox before archiving a quiet proof. An encrypted, HTTP-only cookie scoped to the Gmail API is bound to the owner's current Slugger login for up to 30 days. Signing out or choosing **Disconnect** clears this browser's connection. For a full revocation, remove the app in the Google account's third-party connections. Rotating the session key invalidates all existing local Gmail sessions.
- Searches use Gmail search terms. **Needs reply** estimates which loaded conversations ended with a customer message, excluding common automated senders. **Unread** reflects Gmail labels. Load more to extend either filter. Matching uses the latest corresponding email address and shows up to eight recent orders and eight design requests.
- The viewer renders text, suppresses remote images and provides attachment downloads. Use **Open in Gmail** for the original formatting, multiple recipients or larger outbound files.
- Drafts stay in this tab's memory. Reloading or leaving the page clears them. **Polish with AI** sends only the typed draft through the existing Slugger copy editor when requested. It never includes the original thread, matches or attachments automatically. The owner reviews the suggestion and the final recipient before sending.
- Replies allow eight files up to 4 MB combined. Slugger checks the latest message and reply address again before it sends. If a send is interrupted, check Gmail Sent before retrying.
- For a quote, upload and verify all proof options in the design request first. Include the customer approval link and instructions with the quote.

## Offline checks

Run these from the application root with project dependencies installed. The Gmail tests mock Google calls and use synthetic email only.

```sh
node --import tsx --test scripts/test-gmail.ts
node --require tsx/cjs scripts/test-polish-text.cjs
npm run build
```
