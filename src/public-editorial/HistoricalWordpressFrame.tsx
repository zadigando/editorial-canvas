import { historicalSrcDoc } from "../content/legacy-html.ts";

/** Never inject legacy markup into the application's own React DOM. The
 * sandbox deliberately omits allow-scripts, allow-same-origin, allow-forms,
 * allow-popups and top-navigation; source HTML is kept separately unchanged. */
export function HistoricalWordpressFrame(props: { html: string; title: string }) {
  return <iframe title={props.title} sandbox="" referrerPolicy="no-referrer"
    loading="lazy" srcDoc={historicalSrcDoc(props.html)} />;
}
