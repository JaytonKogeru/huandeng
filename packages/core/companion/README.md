# Tablet Companion

## Pair from Windows Editor

Open a saved, editable slide and choose **Tablet companion** in the Editor toolbar. **Start tablet pairing** always starts a local Windows-only session. The dialog shows the paired slide, a one-time code, and the number of paired devices. Closing this dialog keeps the session open; **Stop tablet session** or closing the project stops it.

For an explicitly managed private HTTPS proxy, a desktop operator can provide a local file to the Editor process through the `HUANDENG_COMPANION_PRIVATE_PROFILE` environment variable. The file must be a regular local file outside the project and any synced or shared folder, readable only by the desktop account and authorized operator. Its bounded JSON has exactly these fields:

```json
{"version":1,"port":4872,"browserOrigin":"https://tablet.private.example","credential":"REPLACE_WITH_32_RANDOM_BYTES_AS_BASE64URL"}
```

Use the same secret in protected proxy configuration. Restart Editor after changing the profile. A valid file adds **Start private tablet pairing** as a separate opt-in button; ordinary pairing stays local-only. The UI shows the private HTTPS address and a one-time pairing code after starting, never the proxy credential or file path. The proxy must already exist and limit access to the private network or device policy. HUANDENG does not create the proxy, issue certificates, open firewall rules, or enable public access.

## Optional CLI

Open the intended project in the local HUANDENG Editor and leave the editor open. In a terminal, run the HUANDENG CLI with an explicit project entry and a slide ID from `inspect`:

```text
huandeng --entry "C:\example\deck.pptd" companion --page <slide-id>
```

The command listens on loopback only. It shows the companion address and waits for local input. Enter `invite` to show a one-time code, `revoke` to close all paired sessions, or `stop` to close the address. Closing the terminal or losing the editor writer also closes the listener. A code is valid for three minutes and the exact slide revision approved when it was issued. Session expiry is eight hours. The same session may refresh later revisions of the same slide; submitted marks always carry exact revisions.

The default address is local to Windows and changes on restart. A separately configured, trusted private HTTPS proxy is required for another device and persistent browser storage across relay restarts. The command can enforce an explicit private origin:

```text
huandeng --entry "C:\example\deck.pptd" companion --page <slide-id> --listen-port <local-port> --browser-origin https://<private-host> --proxy-key-file <private-file>
```

This command does not create a proxy or open firewall rules. The proxy must terminate browser-valid TLS; route only the expected Host to the specified loopback port; preserve the exact public Host and the browser Origin; discard client-provided proxy credentials and forwarding headers; and insert `X-Huandeng-Companion-Proxy` from its protected local configuration. Use a cryptographically random 32-byte base64url secret. Do not reflect the secret to clients. Keep the browser entry at the origin root and do not share that origin with other applications. An unauthenticated shell cannot access slide or annotation data. A bearer session is still required after proxy authentication, and re-pairing is required when the relay restarts.

## Browser workspace

The paired slide opens in one responsive browser workspace: choose Markup for scoped notes, or Paint to open the same editable paint layers used by Windows. In Paint, save to the slide before closing the tab. If Windows changed the page first, keep or download the PSD draft rather than overwriting the newer page. The slide underneath is a reference, separate from the saved artwork; painting does not rasterize native slide text or shapes. Markup's offline queue is separate from Paint: PSD saving needs a live Windows writer, and a failed save offers a local PSD download.

For access away from the same Wi-Fi, the device must be able to reach the configured private HTTPS origin (for example through an existing private VPN). Pairing does not configure the VPN/HTTPS route. The device needs no APK; it uses a browser. Windows Editor and the explicitly started session must stay running.
