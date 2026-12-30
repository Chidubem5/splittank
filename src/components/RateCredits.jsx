import { RATE_CREDITS } from '../utils/rates'

// " · Data by MansaAPI", linked, for each street source a rate came from. The
// sources' terms ask for this wherever their rates show.
export default function RateCredits({ sources = [] }) {
  return sources.filter(source => RATE_CREDITS[source]).map(source => (
    <span key={source}> · <a href={RATE_CREDITS[source].href} target="_blank" rel="noopener noreferrer">{RATE_CREDITS[source].text}</a></span>
  ))
}
