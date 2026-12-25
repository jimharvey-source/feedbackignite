import { useState } from "react";
import MethodLink from "./MethodLink.jsx";
import { TOOL_URLS } from "./mi-session.js";

// The frame round every tool: the navy sidebar and the band in the tool's colour.
// Blue design pattern, 8 December 2026. Styles are in tool.css.
// This file and tool.css are identical in all five tools: change one, change all.
const APP = "https://app.management-ignition.com";
const TOOLS = [
  { key: "goal", name: "Goal Ignite" },
  { key: "delegate", name: "Delegate Ignite" },
  { key: "feedback", name: "Feedback Ignite" },
  { key: "coach", name: "Coach Ignite" },
  { key: "meeting", name: "Meeting Ignite" },
];

export default function ToolShell({ tool, tag, line, methodSlug, user, isPro, remaining, onHistory, onSignIn, onSignOut, onUpgrade, children }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const name = TOOLS.find((t) => t.key === tool).name;
  return (
    <div className="mi-shell" data-tool={tool}>
      <aside className="mi-side">
        <div className="mi-side-top">
          <a className="mi-lockup" href={`${APP}/`} aria-label="Management Ignition: back to dashboard">
            <span className="mi-lockup-mark" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24"><path d="M13.5 2c.5 3-1.2 4.6-2.6 6.1C9.4 9.7 8 11.2 8 13.6 8 16.6 10.2 19 13 19c2.9 0 5-2.3 5-5.3 0-1.9-.8-3.3-1.7-4.4-.2 1.4-.9 2.4-2 2.9.4-3.4-.3-6.6-.8-8.2z" fill="currentColor" /></svg>
            </span>
            <span className="mi-lockup-text" aria-hidden="true">Management<span>Ignition</span></span>
          </a>
          <button type="button" className="mi-menu-btn" aria-expanded={menuOpen} aria-controls="mi-menu" onClick={() => setMenuOpen((o) => !o)}>{menuOpen ? "Close" : "Menu"}</button>
        </div>
        <div id="mi-menu" className={menuOpen ? "mi-menu open" : "mi-menu"}>
          <nav className="mi-nav" aria-label="App">
            <a href={`${APP}/`}>Dashboard</a>
            <a href={`${APP}/people`}>My team</a>
            <a href={`${APP}/actions`}>Actions</a>
            <a href={`${APP}/account`}>Account</a>
            <a href={`${APP}/guide`}>User guide</a>
          </nav>
          <div>
            <p className="mi-side-label">The tools</p>
            <nav className="mi-tools" aria-label="Tools">
              {TOOLS.map((t) => (
                <a key={t.key} href={TOOL_URLS[t.key]} data-tool={t.key} aria-current={t.key === tool ? "page" : undefined}>{t.name}</a>
              ))}
            </nav>
          </div>
          {/* Feedback has no sign-in box or free limit of its own: it passes no handlers, and Sign in goes to the app. */}
          <div className="mi-who">
            {user && <><span className="mi-side-label">Signed in as</span><span className="mi-email">{user.email}</span></>}
            {isPro ? <span className="mi-plan">Full suite</span>
              : Number.isInteger(remaining) && <span className="mi-plan">{remaining} free {remaining === 1 ? "use" : "uses"} left</span>}
            {!user && (onSignIn
              ? <button type="button" className="mi-side-btn solid" onClick={onSignIn}>Sign in</button>
              : <a className="mi-side-btn solid" href={`${APP}/`}>Sign in</a>)}
            {!isPro && onUpgrade && <button type="button" className={user ? "mi-side-btn solid" : "mi-side-btn"} onClick={onUpgrade}>Upgrade</button>}
            {user && onSignOut && <button type="button" className="mi-side-btn" onClick={onSignOut}>Sign out</button>}
          </div>
        </div>
      </aside>

      <main className="mi-main">
        <header className="mi-band">
          <div>
            <span className="mi-band-tag">{tag}</span>
            <h1>{name}</h1>
            <p>{line}</p>
          </div>
          <div className="mi-band-actions">
            <MethodLink slug={methodSlug} className="mi-band-btn" />
            {onHistory && <button type="button" className="mi-band-btn" onClick={onHistory}>History</button>}
          </div>
        </header>
        <div className="mi-body">{children}</div>
      </main>
    </div>
  );
}
