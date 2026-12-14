import { PageShell } from "@/components/site/SiteChrome";
import { NOTE_NAMES } from "@/lib/pitch/keys";
import type { NativeRouteProps } from "./registry";

const FLAT: Record<string, string> = {
  "C#": "Db",
  "D#": "Eb",
  "F#": "Gb",
  "G#": "Ab",
  "A#": "Bb",
};

function shiftFromC(index: number): number {
  return index > 6 ? index - 12 : index;
}

export function ChartPage({ config, content }: NativeRouteProps) {
  const extraSections = (content.sections ?? []).filter(
    (section) => section.id !== "how-to-read" && section.id !== "chart"
  );
  return (
    <PageShell config={config} path="/semitone-key-chart/">
      <section className="page-head">
        <h1>{content.h1}</h1>
        {content.heroText ? <p className="lede">{renderCopy(content.heroText)}</p> : null}
      </section>
      <section id="how-to-read" className="prose-block">
        <h2>How to read the chart</h2>
        <p>A semitone is one step on this chart: C to C# is +1, C to B is −1. The same distance keeps the song&apos;s tempo and length, which is what the pitch changer does when you move the slider.</p>
        <p>Major and minor share a pitch class. C major and C minor are the same row; only the mode changes. When a key has two names (F# and Gb), both are the same pitch, so either spelling is a valid target.</p>
        <p>Count from the song&apos;s current key, not always from C. If the track is in G and the singer wants E, that is five semitones down, the same gap the table shows between those two rows.</p>
      </section>
      <section id="chart" className="prose-block">
        <h2>The 12 keys</h2>
        <p>Shift is the signed semitone distance from C. Positive is up, negative is down, and the pitch changer accepts any integer from −12 to +12.</p>
        <div className="chart-scroll" role="region" aria-labelledby="chart-caption">
          <table className="compare key-chart">
            <caption id="chart-caption">Semitone key chart: major key, minor key, shift from C, and enharmonic spelling</caption>
            <thead>
              <tr>
                <th scope="col">Major</th>
                <th scope="col">Minor</th>
                <th scope="col">From C</th>
                <th scope="col">Also written</th>
              </tr>
            </thead>
            <tbody>
              {NOTE_NAMES.map((name, index) => {
                const shift = shiftFromC(index);
                const label = shift > 0 ? `+${shift}` : String(shift);
                return (
                  <tr key={name}>
                    <th scope="row">{name} major</th>
                    <td>{name} minor</td>
                    <td>{label}</td>
                    <td>{FLAT[name] ? `${FLAT[name]} major / ${FLAT[name]} minor` : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      {extraSections.map((section) => (
        <section key={section.id} id={section.id} className="prose-block">
          <h2>{section.title}</h2>
          {section.body ? <BodyParas text={section.body} /> : null}
          {section.items ? (
            <ul className="plain-list">
              {section.items.map((item) => (
                <li key={item.title}>
                  <strong>{item.title}.</strong> {renderCopy(item.body)}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ))}
    </PageShell>
  );
}


function BodyParas({ text }: { text: string }) {
  const paras = String(text ?? "").split(/\n\n+/).filter(Boolean);
  return (
    <>
      {paras.map((p, index) => (
        <p key={index}>{renderCopy(p)}</p>
      ))}
    </>
  );
}

function renderCopy(value: string) {
  const text = String(value ?? "");
  const chunks = text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/g);
  return chunks.map((chunk, index) => {
    const bold = /^\*\*([^*]+)\*\*$/.exec(chunk);
    if (bold) return <strong key={index}>{bold[1]}</strong>;
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(chunk);
    if (!link) return chunk;
    const label = link[1];
    const href = link[2];
    if (href.startsWith("https://")) {
      return <a key={index} href={href} data-prose-link="" rel="nofollow noopener" target="_blank">{label}</a>;
    }
    return <a key={index} href={href} data-prose-link="">{label}</a>;
  });
}
