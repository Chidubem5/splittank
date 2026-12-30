import { useState, useRef, useEffect, useId } from 'react'

const sameText = (a, b) => String(a).toLowerCase() === String(b).toLowerCase()

// Text box with a filtered dropdown. `onChange` fires on every keystroke; text
// that matches an option in any capitalization is passed on as that option.
// `search`, if given, turns typed text into the matching options, best first;
// the best one is highlighted so Enter picks it.
export default function Combobox({ id, label, options, value, onChange, placeholder, disabled, search }) {
  const [open, setOpen]               = useState(false)
  const [highlighted, setHighlighted] = useState(-1)
  const [typed, setTyped]             = useState(false)  // false = list everything, even with a value picked
  const containerRef = useRef(null)
  const listRef      = useRef(null)
  const prevDisabled = useRef(disabled)
  const listId       = useId()

  const filtered = !typed ? options
    : search ? search(value)
    : options.filter(o => o.toLowerCase().includes(value.toLowerCase().trim()))
  const showList  = open && !disabled && options.length > 0
  const notInList = !open && !disabled && value !== '' && options.length > 0 && !options.includes(value)

  // Open the next field's list once its options load (e.g. models after a make).
  useEffect(() => {
    if (prevDisabled.current && !disabled && options.length > 0 && !value) setOpen(true)
    prevDisabled.current = disabled
  }, [disabled, options, value])

  useEffect(() => {
    function onOutsidePress(e) {
      if (!containerRef.current?.contains(e.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', onOutsidePress)
    return () => document.removeEventListener('pointerdown', onOutsidePress)
  }, [])

  // A new search starts at the top of its results, not where the full list was scrolled.
  useEffect(() => {
    if (typed && listRef.current) listRef.current.scrollTop = 0
  }, [typed, value])

  // Keep the highlighted option visible while arrowing through a long list.
  useEffect(() => {
    if (showList && highlighted >= 0) listRef.current?.children[highlighted]?.scrollIntoView({ block: 'nearest' })
  }, [showList, highlighted])

  function openList() {
    if (disabled || open) return
    setTyped(false)
    setHighlighted(options.indexOf(value))
    setOpen(true)
  }

  function handleChange(e) {
    const text = e.target.value
    onChange(options.find(o => sameText(o, text.trim())) ?? text)
    setTyped(true)
    setOpen(true)
    setHighlighted(search ? 0 : -1)
  }

  function select(option) {
    onChange(option)
    setTyped(false)
    setOpen(false)
  }

  function handleKeyDown(e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) return openList()
      const step = e.key === 'ArrowDown' ? 1 : -1
      setHighlighted(h => Math.max(0, Math.min(h + step, filtered.length - 1)))
    } else if (e.key === 'Enter' && open) {
      const pick = filtered[highlighted] ?? (filtered.length === 1 ? filtered[0] : null)
      if (pick) { e.preventDefault(); select(pick) }
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <div className="combobox" ref={containerRef}>
      <input
        id={id}
        type="text"
        role="combobox"
        aria-label={label}
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && highlighted >= 0 ? `${listId}-${highlighted}` : undefined}
        aria-invalid={notInList || undefined}
        value={value}
        onChange={handleChange}
        onFocus={e => { e.target.select(); openList() }}
        onClick={openList}
        onBlur={() => setOpen(false)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        disabled={disabled}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
      />
      {showList && filtered.length === 0 && (
        <p className="combobox-list combobox-empty" role="status">No matches</p>
      )}
      {showList && filtered.length > 0 && (
        <ul className="combobox-list" role="listbox" id={listId} ref={listRef}>
          {filtered.map((option, i) => (
            <li
              key={option}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={option === value}
              className={`combobox-option${i === highlighted ? ' highlighted' : ''}`}
              onMouseDown={e => { e.preventDefault(); select(option) }}   // preventDefault keeps focus in the box
              onMouseEnter={() => setHighlighted(i)}
            >
              {option}
            </li>
          ))}
        </ul>
      )}
      {notInList && <p className="combobox-hint">Pick one from the list</p>}
    </div>
  )
}
