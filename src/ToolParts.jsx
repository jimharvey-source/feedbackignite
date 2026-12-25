import { useState, useEffect, useId } from "react";
import { fromLine, personRecordUrl } from "./mi-session.js";

// The pieces every tool's page is built from. Blue design pattern, 8 December 2026.
// This file, ToolShell.jsx and tool.css are identical in all five tools: change one, change all.
const DASHBOARD_URL = "https://app.management-ignition.com/";
const SUBSCRIBE_URL = "https://app.management-ignition.com/account";

export const LEVELS = ["Low", "Medium", "High"].map((v) => ({ value: v, label: v }));

// SignInModal styles itself inline from these values; tool.css squares it off.
export const SIGNIN_THEME = {
  COLORS: { navy: "#1A2233", muted: "#4A5568", text: "#1A2233", border: "#CFD8E3", white: "#ffffff" },
  FONT: { sans: 'Lato, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif' },
  SHADOW: "0 18px 44px -24px rgba(11,27,51,0.45)",
  danger: "#B3261E",
};

// Names arrive as typed. "joyce adams" shows as "Joyce Adams". Display only.
export const displayName = (s) => String(s || "").trim().split(/\s+/).map(w => w ? w.charAt(0).toUpperCase() + w.slice(1) : w).join(" ");

export function StepHead({ n, children }) {
  return <div className="mi-step-head"><span className="mi-step-n" aria-hidden="true">{n}</span><h2 className="mi-h2">{children}</h2></div>;
}

export function TextField({ label, ariaLabel, hint, value, onChange, placeholder, multiline, required, rows = 3 }) {
  const id = useId();
  const field = { id, value, onChange: e => onChange(e.target.value), placeholder, "aria-label": ariaLabel };
  return (
    <div className="mi-field">
      {label && <label className="mi-label" htmlFor={id}>{label}{required && <span className="mi-req"> *</span>}</label>}
      {hint && <p className="mi-hint">{hint}</p>}
      {multiline ? <textarea rows={rows} {...field} /> : <input type="text" {...field} />}
    </div>
  );
}

// `wide` is for options that are sentences: they stack and read in sentence case.
export function ToggleGroup({ label, hint, value, onChange, options, wide, required }) {
  return (
    <fieldset className={wide ? "mi-choices wide" : "mi-choices"}>
      <legend className="mi-label">{label}{required && <span className="mi-req"> *</span>}</legend>
      {hint && <p className="mi-hint">{hint}</p>}
      <div>
        {options.map(o => (
          <button type="button" key={o.value} className="mi-choice" onClick={() => onChange(o.value)} aria-pressed={value === o.value}>
            {o.desc ? <><strong>{o.label}</strong><span>{o.desc}</span></> : o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

// What the last tool handed over, exactly as the manager wrote it.
export function CarriedPanel({ carried, firstName }) {
  if (!carried) return null;
  const line = fromLine(carried.from, firstName);
  return (
    <div className="mi-tint">
      {carried.from.person_id
        ? <a href={personRecordUrl(carried.from.person_id)} className="mi-label" style={{ margin: 0 }}>{line}</a>
        : <span className="mi-label" style={{ margin: 0 }}>{line}</span>}
      <dl>{carried.items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    </div>
  );
}

// A framework reading worked out from the form: a zone, a cadence, a mode.
export function Reading({ label, title, lines }) {
  return (
    <div className="mi-tint">
      <p className="mi-label" style={{ margin: "0 0 4px" }}>{label}</p>
      {title && <p className="mi-h3" style={{ color: "inherit" }}>{title}</p>}
      {lines.filter(Boolean).map((l, i) => <p key={i} className="mi-text" style={{ marginTop: 6 }}>{l}</p>)}
    </div>
  );
}

export function SharpenPanel({ title, reason, label = "Suggested rewrite. Edit it if you need to.", value, onChange, rows = 4, useLabel = "Use this and generate the guide", useDisabled, onUse, keepLabel = "Keep my original wording", onKeep, children }) {
  const id = useId();
  return (
    <section className="mi-ask">
      <h2 className="mi-h2">{title}</h2>
      <p className="mi-text" style={{ margin: "8px 0 20px" }}>{reason}</p>
      <label className="mi-label" htmlFor={id}>{label}</label>
      <textarea id={id} className="mi-input" value={value} onChange={e => onChange(e.target.value)} rows={rows} />
      <div className="mi-row" style={{ marginTop: 18 }}>
        <button type="button" className="mi-btn" onClick={onUse} disabled={useDisabled}>{useLabel}</button>
        <button type="button" className="mi-btn ghost" onClick={onKeep}>{keepLabel}</button>
      </div>
      {children}
    </section>
  );
}

// The two outputs. `kind` sets the ground: white for what is shared, navy for the manager's own.
export function OutputBox({ toolName, kind, label, title, shareTitle, content, children }) {
  const [copied, setCopied] = useState(false);
  const [text, setText] = useState(content);
  useEffect(() => { setText(content); }, [content]);
  const copy = () => { navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }); };
  const emailIt = () => {
    const subject = encodeURIComponent(`${toolName}: ${shareTitle}`);
    const body = encodeURIComponent(text);
    const link = document.createElement("a");
    link.href = `mailto:?subject=${subject}&body=${body}`;
    link.target = "_blank";
    document.body.appendChild(link); link.click(); document.body.removeChild(link);
  };
  const shareIt = async () => { if (navigator.share) { try { await navigator.share({ title: `${toolName}: ${shareTitle}`, text }); } catch { emailIt(); } } else { emailIt(); } };
  const own = kind === "private";
  return (
    <section className={own ? "mi-private" : "mi-send"}>
      <p className="mi-label" style={{ margin: 0 }}>{label}</p>
      <h3 className="mi-h2" style={{ marginTop: 8 }}>{title}</h3>
      <textarea className="mi-out" aria-label={shareTitle} value={text} onChange={e => setText(e.target.value)} />
      <div className="mi-row">
        <button type="button" className={own ? "mi-btn on-navy" : "mi-btn"} onClick={copy}>{copied ? "Copied" : "Copy"}</button>
        <button type="button" className={own ? "mi-btn on-navy" : "mi-btn ghost"} onClick={shareIt}>Share</button>
      </div>
      {children}
    </section>
  );
}

// The next step in the chain, in the next tool's colour, with the save beside it.
export function NextOnRecord({ tool, name, onTeam, line, saveState, onSave, handOverState, onHandOver, action }) {
  return (
    <section className="mi-next" data-tool={tool}>
      <div>
        <p className="mi-label tool" style={{ margin: 0 }}>Next on {name}&rsquo;s record</p>
        <p className="mi-h3" style={{ marginTop: 6, fontSize: 20 }}>{line}</p>
      </div>
      <div className="mi-row">
        <button type="button" className={saveState === "saved" ? "mi-btn done" : "mi-btn ghost"} onClick={onSave} disabled={saveState !== "idle"}>
          {saveState === "saved" ? `Saved to ${name}'s record` : saveState === "saving" ? "Saving..." : onTeam ? `Save to ${name}'s record` : `Add ${name} to your team and save`}
        </button>
        <button type="button" className="mi-btn" onClick={onHandOver} disabled={handOverState !== "idle" || saveState === "saving"}>
          {handOverState === "idle" ? action : "Saving..."}
        </button>
      </div>
    </section>
  );
}

export function AddedNote({ person }) {
  return (
    <p className="mi-text">
      {person.first_name} is now on your team. <a href={personRecordUrl(person.id)} className="mi-link">Open {person.first_name}&rsquo;s record</a> to add their role and what they respond to. Every tool reads it.
    </p>
  );
}

export function ResultBar({ note, children }) {
  return (
    <section className="mi-panel mi-bar">
      <p className="mi-text">{note}</p>
      <div className="mi-row">
        {children}
        <a href={DASHBOARD_URL} className="mi-btn ghost">Back to dashboard</a>
      </div>
    </section>
  );
}

export function LastFree({ remaining, noun, onUpgrade }) {
  return (
    <p className="mi-small">
      {remaining === 0 ? `You've used all free ${noun}s.` : `Last free ${noun}.`}{" "}
      <button type="button" className="mi-link" onClick={onUpgrade}>Upgrade for unlimited access.</button>
    </p>
  );
}

export function UpgradeModal({ toolName, limitHeading, triggered, onClose }) {
  const heading = triggered === "limit" ? limitHeading
    : triggered === "pdf" ? "The branded PDF comes with a subscription"
    : `${toolName} is part of Management Ignition`;
  return (
    <div role="dialog" aria-modal="true" aria-label={heading} className="mi-veil">
      <div className="mi-dialog">
        <h2 className="mi-h2">{heading}</h2>
        <p className="mi-text">One Management Ignition subscription opens all five tools, with a record for each person on your team and every guide as a branded PDF. If you have an access code, enter it on the same page.</p>
        <div className="mi-row">
          <a href={SUBSCRIBE_URL} target="_blank" rel="noreferrer" className="mi-btn">See subscription options</a>
          <button type="button" className="mi-btn ghost" onClick={onClose}>Maybe later</button>
        </div>
      </div>
    </div>
  );
}

export function Drawer({ title, onClose, children }) {
  return (
    <div className="mi-veil side">
      <div className="mi-drawer" role="dialog" aria-modal="true" aria-label={title}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <h3 className="mi-h2">{title}</h3>
          <button type="button" className="mi-close" aria-label="Close" onClick={onClose}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function DrawerItem({ title, date, line, children }) {
  return (
    <div className="mi-item">
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
        <strong>{title}</strong>
        <span className="mi-small" style={{ whiteSpace: "nowrap" }}>{date}</span>
      </div>
      {line && <p className="mi-small" style={{ margin: "4px 0 0" }}>{line}</p>}
      {children && <div className="mi-row" style={{ marginTop: 8 }}>{children}</div>}
    </div>
  );
}

export function HowItWorks({ steps }) {
  return (
    <section>
      <h2 className="mi-label">How it works</h2>
      <div className="mi-three">
        {steps.map(([title, desc]) => (
          <div key={title} style={{ borderTop: "4px solid var(--tool)", paddingTop: 12 }}>
            <h3 className="mi-h3">{title}</h3>
            <p className="mi-text" style={{ marginTop: 4 }}>{desc}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export function ToolFoot({ toolName, isPro, remaining, onUpgrade }) {
  return (
    <footer className="mi-foot">
      <p>
        {toolName}, part of <a href="https://management-ignition.com">Management Ignition</a>
        {onUpgrade && !isPro && <> · {remaining} free {remaining === 1 ? "use" : "uses"} remaining · <button type="button" className="mi-link" onClick={onUpgrade}>Upgrade</button></>}
        {isPro && <> · Pro, unlimited access</>}
      </p>
    </footer>
  );
}
