import { EXAMPLES, colorFor, displayName } from '../classes'

// Small row of the six example images ("or try an example"). `selected` = file name of the current image.
export default function ExampleStrip({ onPick, disabled, selected }) {
  return (
    <div className="flex gap-2">
      {EXAMPLES.map((ex) => (
        <button
          key={ex.name}
          type="button"
          disabled={disabled}
          title={displayName(ex.name)}
          aria-label={`${displayName(ex.name)} example`}
          onClick={() => onPick(ex)}
          className={`relative size-[46px] overflow-hidden rounded-[7px] border-2 disabled:opacity-60 ${
            selected === `${ex.name}.jpg` ? 'border-steel' : 'border-transparent hover:border-line'
          }`}
        >
          <img src={ex.url} alt="" className="size-full object-cover" />
          <span className="absolute bottom-[3px] right-[3px] size-2 rounded-full ring-1 ring-white" style={{ background: colorFor(ex.name) }} />
        </button>
      ))}
    </div>
  )
}
