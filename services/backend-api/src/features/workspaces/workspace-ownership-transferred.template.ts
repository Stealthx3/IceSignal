import { EMAIL_LIGHT as C } from "../../infra/email-render";

export default `{{#> emailShell}}
<h1 class="email-fg" style="margin:0 0 16px;font-size:21px;line-height:1.3;font-weight:700;color:${C.fg};">You are now the owner of {{workspaceName}}</h1>
<p class="email-muted" style="margin:0 0 24px;font-size:15px;line-height:1.6;color:${C.fgMuted};">Ownership of the <strong class="email-fg" style="color:${C.fg};">{{workspaceName}}</strong> workspace on IceSignal has been transferred to you. You now have full control of the workspace, including its members.</p>
{{emailButton settingsUrl "Open workspace settings"}}
{{/emailShell}}`;
