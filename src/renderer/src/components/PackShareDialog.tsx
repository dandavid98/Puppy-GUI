import { useEffect, useRef, useState } from 'react'
import { accessProblem, type PackAccess } from '@shared/packs'
import { BUTTON, PRIMARY_BUTTON } from './ui/Page'

interface Props {
  /** The pack being shared; null keeps the dialog closed. */
  packName: string | null
  onShare: (access: PackAccess) => void
  onCancel: () => void
}

const CHOICES = [
  { level: 'ad_group', label: 'My team', hint: 'Only members of one AD group can find and install it.' },
  { level: 'public', label: 'Everyone at Walmart', hint: 'Anyone who uses the marketplace can find it.' },
  { level: 'private', label: 'Only me', hint: 'For your own other computers.' },
] as const

/** Who a pack is shared with. Built on the native <dialog>, like ConfirmDialog: focus, Escape and the backdrop come with it. */
export function PackShareDialog({ packName, onShare, onCancel }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [level, setLevel] = useState<PackAccess['level']>('ad_group')
  const [group, setGroup] = useState('')

  useEffect(() => {
    const element = dialog.current
    if (packName && !element?.open) element?.showModal()
    if (!packName && element?.open) element.close()
  }, [packName])

  const access: PackAccess = level === 'ad_group' ? { level, group } : { level }
  const problem = accessProblem(access)

  return (
    <dialog
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault()
        onCancel()
      }}
      aria-labelledby="share-title"
      className="m-auto w-[26rem] rounded-2xl border border-line bg-surface p-6 text-ink shadow-[0_20px_60px_rgba(0,0,0,0.25)] backdrop:bg-black/30"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!problem) onShare(access)
        }}
      >
        <h2 id="share-title" className="text-base font-semibold">Share {packName}</h2>
        <p className="mt-1 text-sm text-muted">Who may find and install it? They also get its instructions, so check them for anything that should stay in the team.</p>
        <fieldset className="mt-4 space-y-2">
          <legend className="sr-only">Who can find it</legend>
          {CHOICES.map((choice) => (
            <label key={choice.level} className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-sm ${level === choice.level ? 'border-accent/60 bg-accent-soft' : 'border-line hover:bg-raised'}`}>
              <input type="radio" name="share-access" value={choice.level} checked={level === choice.level} onChange={() => setLevel(choice.level)} className="mt-0.5 accent-accent" />
              <span>
                <span className="font-medium">{choice.label}</span>
                <span className="block text-xs text-muted">{choice.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {level === 'ad_group' && (
          <div className="mt-3">
            <label htmlFor="share-group" className="mb-1 block text-sm font-medium">AD group</label>
            <input id="share-group" value={group} onChange={(event) => setGroup(event.target.value)} placeholder="Your team's AD group" autoFocus className="w-full rounded-lg border border-line bg-canvas px-3 py-1.5 text-sm focus:border-accent/60 focus:outline-none" />
            <p className="mt-1 text-xs text-muted">Not sure of its name? Ask Code Puppy for the AD group locator agent.</p>
          </div>
        )}
        {problem && group.trim() !== '' && <p role="alert" className="mt-2 text-sm text-danger">{problem}</p>}
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className={BUTTON}>Cancel</button>
          <button type="submit" disabled={problem !== null} className={PRIMARY_BUTTON}>Share</button>
        </div>
      </form>
    </dialog>
  )
}
