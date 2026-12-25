import { useState, useEffect, useRef } from 'react'
import ToolShell from './ToolShell.jsx'
import {
  LEVELS, StepHead, TextField, ToggleGroup, CarriedPanel, Reading, SharpenPanel,
  NextOnRecord, AddedNote, ResultBar, ToolFoot,
} from './ToolParts.jsx'
import {
  createSuiteClient,
  personIdFromUrl,
  loadPerson,
  loadManagerName,
  saveToolSession,
  parseSharpened,
  findPersonByName,
  createPerson,
  splitName,
  openNextTool,
  sourceSessionIdFromUrl,
  loadSourceSession,
  carriedFrom,
} from './mi-session.js'

const supabase = createSuiteClient({
  url: 'https://fdiitxhgfytvlbtokbok.supabase.co',
  anonKey: 'sb_publishable_JQMFDaTz5g-2ZlitosUTeA_C9B48-Lc',
})

export default function App() {
  const [managerName, setManagerName] = useState('')
  const [recipientName, setRecipientName] = useState('')
  const [inputText, setInputText] = useState('')
  const [tone, setTone] = useState('Empathetic')
  // One shared scale across the suite: Low, Medium, High (agreed 27 October).
  const [skill, setSkill] = useState('Medium')
  const [confidence, setConfidence] = useState('Medium')
  // What the last tool handed over, shown exactly as the manager wrote it.
  const [carried, setCarried] = useState(null)
  const [carryError, setCarryError] = useState('')
  const [subject, setSubject] = useState('')
  const [output, setOutput] = useState('')
  const [guide, setGuide] = useState('')
  const [cadence, setCadence] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [guideCopied, setGuideCopied] = useState(false)
  const outputRef = useRef(null)

  // The suite. Feedback has never had sign-in of its own, and it still does
  // not need one: arriving from the app carries the session in a cookie. On
  // its own it works exactly as before, for anyone, with no account.
  const [user, setUser] = useState(null)
  const [person, setPerson] = useState(null)
  const [saveState, setSaveState] = useState('idle')
  // Started in the tool rather than from the app: is this person already on the team?
  const [teamMatch, setTeamMatch] = useState(null)
  const [addedPerson, setAddedPerson] = useState(null)
  // The saved session, kept so the hand-over never saves twice.
  const [savedSession, setSavedSession] = useState(null)
  const [handOverState, setHandOverState] = useState('idle')

  // The sharpening check. Vague notes produce vague feedback however good the
  // main prompt is, so this runs first and offers a sharper version.
  const [notesCheck, setNotesCheck] = useState(null)
  const [sharpenedNotes, setSharpenedNotes] = useState('')
  const [notesAccepted, setNotesAccepted] = useState(false)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setUser(data.session?.user || null))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => setUser(session?.user || null))
    return () => sub.subscription.unsubscribe()
  }, [])

  // The manager's name comes from their account. Keyed on the id, so it fills once and never
  // comes back over a name the manager has cleared or changed.
  useEffect(() => {
    if (!user?.id) return
    let cancelled = false
    loadManagerName(supabase, user.id).then(name => {
      if (!cancelled && name) setManagerName(prev => prev || name)
    })
    return () => { cancelled = true }
  }, [user?.id])

  useEffect(() => {
    if (!user) { setPerson(null); return }
    let cancelled = false
    loadPerson(supabase, personIdFromUrl()).then(p => {
      if (cancelled || !p) return
      setPerson(p)
      // Pre-fill from the record, without overwriting anything already typed.
      setRecipientName(prev => prev || [p.first_name, p.last_name].filter(Boolean).join(' '))
    })
    return () => { cancelled = true }
  }, [user])

  // A hand-over from Delegate: the task is the subject, and what was agreed sits beside it.
  useEffect(() => {
    if (!user) return
    const fromId = sourceSessionIdFromUrl()
    if (!fromId) return
    let cancelled = false
    loadSourceSession(supabase, fromId).then(({ session: src, error: srcError }) => {
      if (cancelled) return
      if (srcError || !src) {
        setCarryError('The work this came from could not be loaded, so nothing was carried over.')
        return
      }
      const c = carriedFrom(src)
      setCarried({ ...c, from: src })
      setSubject(prev => prev || c.subject || '')
    })
    return () => { cancelled = true }
  }, [user])

  // What the record already knows. Good feedback leads from a real strength,
  // and this is where the real strength is written down.
  const personContext = person ? [
    person.first_name ? `Name: ${[person.first_name, person.last_name].filter(Boolean).join(' ')}` : '',
    person.role_title ? `Role: ${person.role_title}` : '',
    person.strengths ? `Where they are strong: ${person.strengths}` : '',
    person.development_focus ? `The next step up for them: ${person.development_focus}` : '',
    person.motivation ? `What they respond to: ${person.motivation}` : '',
  ].filter(Boolean).join('\n') : ''

  // Names as they will appear in the writing. Capitalised the way Delegate does it.
  const capitaliseName = (name) => name.trim().split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
  const names = {
    managerName: capitaliseName(managerName),
    recipientName: capitaliseName(recipientName),
  }

  const handleGenerate = async () => {
    if (!managerName.trim()) {
      setError('Please enter your name before generating.')
      return
    }
    if (!recipientName.trim()) {
      setError('Please enter the name of the person this feedback is for.')
      return
    }
    if (!inputText.trim()) {
      setError('Please enter your feedback notes before generating.')
      return
    }
    setError('')
    setOutput('')
    setGuide('')
    setCadence('')
    setSaveState('idle')
    setAddedPerson(null)
    setSavedSession(null)
    setNotesCheck(null)
    setLoading(true)

    if (!notesAccepted) {
      try {
        const checkRes = await fetch('/api/generate-feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'check', inputText: inputText.trim() })
        })
        const checkData = await checkRes.json()
        const text = checkData.text || ''
        const status = (text.match(/STATUS:\s*(PASS|FAIL)/i)?.[1] || 'PASS').toUpperCase()
        if (status === 'FAIL') {
          setNotesCheck({ reason: text.match(/REASON:\s*(.+)/i)?.[1]?.trim() || '' })
          setSharpenedNotes(parseSharpened(text, inputText.trim()))
          setLoading(false)
          return
        }
      } catch {
        // The check is a courtesy, not a gate. Carry on.
      }
      setNotesAccepted(true)
    }

    await runGenerate(inputText.trim())
  }

  const runGenerate = async (notes) => {
    setLoading(true)
    try {
      const res = await fetch('/api/generate-feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inputText: notes, tone, skill, confidence, personContext, ...names })
      })

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}))
        setError(res.status === 503
          ? 'The service is busy right now. Please try again in a moment.'
          : errData.error || 'Something went wrong. Please try again.')
        return
      }

      const data = await res.json()
      const result = data.result || ''
      const guideResult = data.guide || ''

      // Never leave the manager looking at an empty pane wondering what happened.
      if (!result && !guideResult) {
        setError('The model returned an empty answer. Please try again.')
        return
      }

      const cadenceMarker = '===CADENCE==='
      const cadenceIndex = result.indexOf(cadenceMarker)
      if (cadenceIndex !== -1) {
        setOutput(result.slice(0, cadenceIndex).trim())
        setCadence(result.slice(cadenceIndex + cadenceMarker.length).trim())
      } else {
        setOutput(result)
      }
      setGuide(guideResult)

      setTimeout(() => {
        outputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 100)

    } catch (err) {
      setError('Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const handleCopy = () => {
    if (!output) return
    navigator.clipboard.writeText(output).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    })
  }

  const handleMail = () => {
    if (!output) return
    const subject = encodeURIComponent(names.recipientName ? `Development feedback for ${names.recipientName}` : 'Your development feedback')
    const body = encodeURIComponent(output)
    window.location.href = `mailto:?subject=${subject}&body=${body}`
  }

  const handleShare = async () => {
    if (!output) return
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Development feedback',
          text: output
        })
      } catch (err) {
        // User cancelled: do nothing
      }
    } else {
      // Fallback: copy and show message
      navigator.clipboard.writeText(output)
      alert('Copied to clipboard. Paste into WhatsApp, Slack, or wherever you need it.')
    }
  }

  const handleGuideCopy = () => {
    if (!guide) return
    navigator.clipboard.writeText(guide).then(() => {
      setGuideCopied(true)
      setTimeout(() => setGuideCopied(false), 2000)
    })
  }

  const handleGuideShare = async () => {
    if (!guide) return
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Conversation guide',
          text: guide
        })
      } catch (err) {
        // User cancelled: do nothing
      }
    } else {
      navigator.clipboard.writeText(guide)
      alert('Copied to clipboard. Paste into your notes or wherever you need it.')
    }
  }

  useEffect(() => {
    if (!output || !user || person) { setTeamMatch(null); return }
    let cancelled = false
    findPersonByName(supabase, names.recipientName).then(({ person: match, error: findError }) => {
      if (findError) console.error('findPersonByName failed:', findError.message)
      if (!cancelled) setTeamMatch(match || null)
    })
    return () => { cancelled = true }
  }, [output, user, person, names.recipientName])

  const handleSaveToPerson = async () => {
    if (!output) return
    setSaveState('saving')
    // Three cases: sent here from the app with a person; started here with a name already
    // on the team; started here with someone new, who is added first.
    let target = person || teamMatch
    if (!target) {
      const { person: created, error: addError } = await createPerson(supabase, names.recipientName)
      if (addError || !created) {
        console.error('createPerson failed:', addError?.message)
        setSaveState('idle')
        setError('That person could not be added to your team, so nothing was saved.')
        return null
      }
      target = created
      setAddedPerson(created)
    }
    setPerson(target)
    const { data, error: saveError } = await saveToolSession(supabase, {
      tool: 'feedback',
      personId: target.id,
      title: `Feedback for ${target.first_name}`,
      // A thread started here is named from the manager's own notes, cut to about eight words.
      threadSubject: subject || inputText,
      inputs: { inputText, tone, skill, confidence, subject, ...names },
      outputs: { output, guide, cadence },
    })
    if (saveError) {
      setSaveState('idle')
      setError('That could not be saved to the person record.')
      return null
    }
    setSavedSession(data)
    setSaveState('saved')
    return { session: data, person: target }
  }

  // The chain. Save first and confirm the id, then open Coach with it, so the
  // development point arrives on the first click.
  const handleTakeToCoaching = async () => {
    if (handOverState !== 'idle') return
    setHandOverState('saving')
    let session = savedSession
    let target = person || teamMatch
    if (!session) {
      const saved = await handleSaveToPerson()
      if (!saved || !saved.session?.id) { setHandOverState('idle'); return }
      session = saved.session
      target = saved.person
    }
    try {
      openNextTool('coach', { personId: target.id, fromSessionId: session.id, threadId: session.thread_id })
    } catch (err) {
      console.error('handleTakeToCoaching failed:', err.message)
      setHandOverState('idle')
      setError('Coach Ignite could not be opened. Your feedback is saved.')
    }
  }

  // Two PDFs for two readers. The recipient's copy is the feedback alone.
  // The manager's pack carries the notes, the cadence and the guide, and is
  // never the thing to hand over.
  const [downloadingPdf, setDownloadingPdf] = useState('')
  const handleDownloadPdf = async (variant) => {
    if (!output) return
    setDownloadingPdf(variant)
    try {
      const res = await fetch('/api/generate-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tool: 'feedback', variant, inputText, tone, skill, confidence, output, guide, cadence, ...names })
      })
      if (!res.ok) throw new Error('PDF generation failed')
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      const who = names.recipientName || 'Development feedback'
      a.download = variant === 'recipient' ? `Feedback for ${who}.pdf` : `Feedback Ignite - ${who} - manager's pack.pdf`
      document.body.appendChild(a); a.click(); a.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      setError('The PDF could not be generated. Please try again.')
    } finally {
      setDownloadingPdf('')
    }
  }

  const onTeam = person || teamMatch
  const canSave = Boolean(user && splitName(names.recipientName))
  const shortName = onTeam?.first_name || names.recipientName.split(' ')[0] || 'them'
  const hasGap = /\[[^\]]+\]/.test(sharpenedNotes)

  return (
    <ToolShell
      tool="feedback"
      tag="People · the third P"
      line="Turn rough notes into feedback they can act on. In your words, with nothing added."
      methodSlug="feedback"
      user={user}
    >
      {carryError && <p className="mi-alert" role="alert">{carryError}</p>}

      <section className="mi-panel">
        <StepHead n="1">Who this is for</StepHead>
        <div className="mi-stack">
          <CarriedPanel carried={carried} firstName={person?.first_name} />
          {person && (
            <Reading
              label={`From ${person.first_name}'s record`}
              lines={[
                'This will be written from what you already know about them, and saved to their record.',
                person.strengths && `Where they are strong: ${person.strengths}`,
                person.development_focus && `The next step up: ${person.development_focus}`,
              ]}
            />
          )}
          <div className="mi-two">
            <TextField label="Manager name" value={managerName} onChange={v => { setManagerName(v); setError('') }} placeholder="Your name" required />
            <TextField label="Recipient name" value={recipientName} onChange={v => { setRecipientName(v); setError('') }} placeholder="Their name" required />
          </div>
        </div>
      </section>

      <section className="mi-panel">
        <StepHead n="2">Your feedback notes</StepHead>
        <TextField
          label="What do you want to say?"
          hint="Describe what happened, in what context, and what you want this person to develop. The more specific you are, the more useful the output."
          value={inputText}
          onChange={v => { setInputText(v); setError(''); setNotesAccepted(false) }}
          placeholder="e.g. Sarah presented the Q3 numbers to the leadership team last Thursday. She had clearly done the analysis but when challenged by the CEO on the assumptions, she became flustered and couldn't defend her methodology. She needs to be able to hold her ground under pressure and come with stronger narrative, not just numbers."
          multiline required rows={7}
        />
      </section>

      <section className="mi-panel">
        <StepHead n="3">About {names.recipientName || 'this person'}, and your style</StepHead>
        <div className="mi-stack" style={{ gap: 24 }}>
          <div className="mi-two">
            <ToggleGroup label="Skill level" hint="How capable are they at this type of task or responsibility?" value={skill} onChange={setSkill} options={LEVELS} />
            <ToggleGroup label="Confidence level" hint="How confident are they in their own ability right now?" value={confidence} onChange={setConfidence} options={LEVELS} />
          </div>
          <ToggleGroup label="Feedback style" value={tone} onChange={setTone} wide
            options={[
              { value: 'Empathetic', label: 'Empathetic', desc: 'Warm and supportive, still direct and clear' },
              { value: 'Direct', label: 'Direct', desc: 'Concise and professional, respectful but unambiguous' },
            ]} />
          {error && !output && <p className="mi-error" role="alert">{error}</p>}
          <div>
            <button className="mi-btn main" onClick={handleGenerate} disabled={loading} type="button">
              {loading ? 'Generating...' : 'Generate feedback'}
            </button>
          </div>
        </div>
      </section>

      {notesCheck && !notesAccepted && (
        <SharpenPanel title="Your notes need sharpening" reason={notesCheck.reason}
          label="Your words, tightened. Anything in square brackets is a gap only you can fill."
          value={sharpenedNotes} onChange={setSharpenedNotes} rows={6}
          useLabel={hasGap ? 'Answer the bracketed questions first' : 'Use this'} useDisabled={hasGap}
          onUse={() => { setNotesAccepted(true); setInputText(sharpenedNotes); setNotesCheck(null); runGenerate(sharpenedNotes) }}
          keepLabel="Keep what I wrote"
          onKeep={() => { setNotesAccepted(true); setNotesCheck(null); runGenerate(inputText.trim()) }}>
          <p className="mi-small" style={{ marginTop: 16 }}>
            Feedback about a trait is hard to act on. Feedback about a moment is not. This is
            the difference between someone knowing you are unhappy and someone knowing what to
            do on Monday.
          </p>
        </SharpenPanel>
      )}

      {output && (
        <div ref={outputRef} className="mi-stack" style={{ gap: 24 }}>
          <h2 className="mi-h2" style={{ fontSize: 32 }}>Your feedback, reframed</h2>

          <div className={guide || cadence ? 'mi-two outputs' : undefined}>
            <section className="mi-send">
              <p className="mi-label" style={{ margin: 0 }}>For {shortName} · ready to send</p>
              <h3 className="mi-h2" style={{ marginTop: 8 }}>Feedback note</h3>
              <textarea className="mi-out" aria-label="Feedback note" value={output} onChange={e => setOutput(e.target.value)} />
              <div className="mi-row">
                <button className="mi-btn" onClick={handleCopy} type="button">{copied ? 'Copied' : 'Copy'}</button>
                <button className="mi-btn ghost" onClick={handleMail} type="button">Email</button>
                <button className="mi-btn ghost" onClick={handleShare} type="button">Share</button>
                <button className="mi-btn ghost" onClick={() => handleDownloadPdf('recipient')} disabled={!!downloadingPdf} type="button">
                  {downloadingPdf === 'recipient' ? 'Preparing…' : `PDF for ${names.recipientName.split(' ')[0] || 'them'}`}
                </button>
              </div>
            </section>

            {(guide || cadence) && (
              <section className="mi-private">
                <p className="mi-label" style={{ margin: 0 }}>For you · private</p>
                <h3 className="mi-h2" style={{ marginTop: 8 }}>How to have this conversation</h3>
                {guide && (
                  <>
                    <GuideDisplay content={guide} />
                    <div className="mi-row" style={{ marginTop: 22 }}>
                      <button className="mi-btn on-navy" onClick={handleGuideCopy} type="button">{guideCopied ? 'Copied' : 'Copy'}</button>
                      <button className="mi-btn on-navy" onClick={handleGuideShare} type="button">Share</button>
                      <button className="mi-btn on-navy" onClick={() => handleDownloadPdf('manager')} disabled={!!downloadingPdf} type="button">
                        {downloadingPdf === 'manager' ? 'Preparing…' : "Manager's pack"}
                      </button>
                    </div>
                  </>
                )}
                {cadence && (
                  <div className="mi-cadence">
                    <p className="mi-label">Suggested feedback cadence</p>
                    <CadenceDisplay content={cadence} />
                  </div>
                )}
              </section>
            )}
          </div>

          {error && <p className="mi-error" role="alert">{error}</p>}

          {canSave && (
            <NextOnRecord tool="coach" name={shortName} onTeam={onTeam} line="Coaching, on the development point."
              saveState={saveState} onSave={handleSaveToPerson} handOverState={handOverState} onHandOver={handleTakeToCoaching} action="Take this to coaching" />
          )}
          {addedPerson && saveState === 'saved' && <AddedNote person={addedPerson} />}

          <ResultBar note="The note is editable. Adjust it to fit your voice before sharing.">
            {!guide && (
              <button className="mi-btn ghost" onClick={() => handleDownloadPdf('manager')} disabled={!!downloadingPdf} type="button">
                {downloadingPdf === 'manager' ? 'Preparing…' : "Manager's pack"}
              </button>
            )}
          </ResultBar>
        </div>
      )}

      <ToolFoot toolName="Feedback Ignite" />
    </ToolShell>
  )
}

function GuideDisplay({ content }) {
  // The known section headings from the prompt.
  const KNOWN_HEADINGS = [
    'Before the conversation',
    'Tone and approach',
    'How much direction to give',
    'What to listen for',
    'Suggested opening'
  ]
  const isHeading = (s) =>
    KNOWN_HEADINGS.some(h => s.trim().toLowerCase() === h.toLowerCase())

  // Split on the section marker. The model emits the marker between every block,
  // so headings and their bodies arrive as alternating blocks. Pair each known
  // heading with the block that follows it.
  const blocks = content.split('===SECTION===').map(s => s.trim()).filter(Boolean)
  const sections = []
  for (let i = 0; i < blocks.length; i++) {
    if (isHeading(blocks[i])) {
      const heading = KNOWN_HEADINGS.find(h => h.toLowerCase() === blocks[i].toLowerCase())
      const next = blocks[i + 1]
      if (next && !isHeading(next)) {
        sections.push({ heading, body: next })
        i++ // consume the body block
      } else {
        sections.push({ heading, body: '' })
      }
    } else {
      // A stray body block with no preceding heading: render as plain prose.
      sections.push({ heading: '', body: blocks[i] })
    }
  }

  return (
    <div className="mi-guide">
      {sections.map((section, i) => (
        <div key={i}>
          {section.heading && <h4 className="mi-h3">{section.heading}</h4>}
          {section.body && <p className="mi-text">{section.body}</p>}
        </div>
      ))}
    </div>
  )
}

function CadenceDisplay({ content }) {
  const pillRegex = /\[([^\]]+)\]/g
  const pills = []
  let match
  while ((match = pillRegex.exec(content)) !== null) pills.push(match[1])
  const prose = content.replace(pillRegex, '').trim()
  return (
    <>
      {prose && <p className="mi-text">{prose}</p>}
      {pills.length > 0 && (
        <div className="mi-row" style={{ marginTop: 12 }}>
          {pills.map((p, i) => <span key={i} className="mi-tag">{p}</span>)}
        </div>
      )}
    </>
  )
}
