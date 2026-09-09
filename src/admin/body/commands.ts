import { TextSelection, type Command } from "prosemirror-state";
import { setBlockType } from "prosemirror-commands";
import { bodySchema } from "./document.ts";

/** A caption is inline, but converting it into a heading would replace its
 * entire image block. Text formatting must not implicitly remove media. */
export function formatTextBlock(level: number | null): Command {
  return (state, dispatch) => {
    let hasImage = state.selection.$from.parent.type.name === "image";
    state.doc.nodesBetween(state.selection.from, state.selection.to, (node) => {
      if (node.type.name === "image") hasImage = true;
    });
    return (
      !hasImage &&
      setBlockType(
        bodySchema.nodes[level === null ? "paragraph" : "heading"]!,
        level === null ? undefined : { level },
      )(state, dispatch)
    );
  };
}
export const captionBreak: Command = (state, dispatch) => {
  if (state.selection.$from.parent.type.name !== "image") return false;
  if (dispatch)
    dispatch(state.tr.replaceSelectionWith(bodySchema.node("hard_break")).scrollIntoView());
  return true;
};
export const paragraphAfterDocument: Command = (state, dispatch) => {
  if (dispatch) {
    const end = state.doc.content.size;
    const tr = state.tr.insert(end, bodySchema.node("paragraph"));
    dispatch(tr.setSelection(TextSelection.create(tr.doc, end + 1)).scrollIntoView());
  }
  return true;
};
