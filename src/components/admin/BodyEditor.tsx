import { useEffect, useRef, useState } from "react";
import { EditorState, type Command, type Selection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { baseKeymap, toggleMark, wrapIn, chainCommands, exitCode } from "prosemirror-commands";
import { history, undo, redo } from "prosemirror-history";
import { keymap } from "prosemirror-keymap";
import { wrapInList, splitListItem, liftListItem } from "prosemirror-schema-list";
import type { AnyEditorialMediaReference, EditorialDocument } from "../../content/domain/document";
import { isDocumentLinkUrl } from "../../content/domain/document-urls";
import {
  bodySchema,
  toEditorDocument,
  fromEditorDocument,
  youtubeInput,
} from "../../admin/body/document";
import { cleanPastedHtml } from "../../admin/body/paste";
import { captionBreak, formatTextBlock, paragraphAfterDocument } from "../../admin/body/commands";
import { AdminButton } from "./common";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "../ui/dialog";
import "prosemirror-view/style/prosemirror.css";
import "./body-editor.css";

type Props = {
  initial: EditorialDocument;
  disabled: boolean;
  onChange: (document: EditorialDocument) => void;
};
type ImageSelection = { pos: number; media: AnyEditorialMediaReference };

export function BodyEditor({ initial, disabled, onChange }: Props) {
  const mount = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const callback = useRef(onChange);
  callback.current = onChange;
  const [notice, setNotice] = useState("");
  const [format, setFormat] = useState("paragraph");
  const [marks, setMarks] = useState<string[]>([]);
  const [dialog, setDialog] = useState<"link" | "youtube" | "image" | null>(null);
  const [url, setUrl] = useState("");
  const [dialogError, setDialogError] = useState("");
  const selection = useRef<Selection | null>(null);
  const [image, setImage] = useState<ImageSelection | null>(null);
  const [alt, setAlt] = useState("");
  const [decorative, setDecorative] = useState(false);

  useEffect(() => {
    if (!mount.current) return;
    const view = new EditorView(mount.current, {
      state: EditorState.create({
        doc: toEditorDocument(initial),
        plugins: [
          history(),
          keymap({
            "Mod-z": undo,
            "Mod-Shift-z": redo,
            "Mod-y": redo,
            "Mod-b": toggleMark(bodySchema.marks["strong"]!),
            "Mod-i": toggleMark(bodySchema.marks["em"]!),
            Enter: chainCommands(
              captionBreak,
              splitListItem(bodySchema.nodes["list_item"]!),
              baseKeymap["Enter"]!,
            ),
            "Mod-Enter": paragraphAfterDocument,
            "Shift-Enter": chainCommands(exitCode, (state, dispatch) => {
              if (dispatch)
                dispatch(
                  state.tr.replaceSelectionWith(bodySchema.node("hard_break")).scrollIntoView(),
                );
              return true;
            }),
          }),
          keymap(baseKeymap),
        ],
      }),
      attributes: {
        role: "textbox",
        "aria-label": "Corpo do artigo",
        "aria-multiline": "true",
        spellcheck: "true",
        lang: "pt-BR",
      },
      dispatchTransaction(transaction) {
        const next = view.state.apply(transaction);
        view.updateState(next);
        const parent = next.selection.$from.parent;
        setFormat(parent.type.name === "heading" ? `h${parent.attrs["level"]}` : "paragraph");
        setMarks((next.storedMarks ?? next.selection.$from.marks()).map((mark) => mark.type.name));
        if (transaction.docChanged) callback.current(fromEditorDocument(next.doc, initial.version));
      },
      transformPastedHTML(html) {
        const result = cleanPastedHtml(html, view.dom.ownerDocument);
        if (result.simplified)
          setNotice(
            "O conteúdo colado foi simplificado. Confira a estrutura: tabelas e listas aninhadas viraram texto; mídias não foram importadas.",
          );
        return result.html;
      },
      nodeViews: {
        image(node, _view, getPos) {
          const dom = document.createElement("figure");
          const button = document.createElement("button");
          button.type = "button";
          button.contentEditable = "false";
          button.className = "body-image-control";
          button.textContent = "Imagem existente · Editar descrição";
          let current = node;
          button.onclick = () => {
            if (!view.editable) return;
            const pos = getPos();
            if (pos === undefined) return;
            const media = current.attrs["media"] as AnyEditorialMediaReference;
            setImage({ pos, media });
            setAlt(media.alt ?? "");
            setDecorative(media.alt === "" && !media.link);
            setDialogError("");
            setDialog("image");
          };
          const caption = document.createElement("figcaption");
          caption.setAttribute("data-placeholder", "Escreva uma legenda, se necessário");
          dom.append(button, caption);
          return {
            dom,
            contentDOM: caption,
            update(next) {
              if (next.type !== node.type) return false;
              current = next;
              return true;
            },
            stopEvent: (event) => button.contains(event.target as Node),
          };
        },
      },
    });
    editor.current = view;
    return () => {
      view.destroy();
      editor.current = null;
    };
  }, [initial]);

  useEffect(() => {
    editor.current?.setProps({ editable: () => !disabled });
  }, [disabled]);
  function run(command: Command) {
    const view = editor.current;
    if (!view || disabled) return;
    if (!command(view.state, view.dispatch, view))
      setNotice(
        "Selecione um parágrafo para aplicar este formato. Para sair de uma lista, use Lista → Sair da lista.",
      );
    view.focus();
  }
  function openDialog(kind: "link" | "youtube") {
    const view = editor.current;
    if (!view) return;
    selection.current = view.state.selection;
    const link = view.state.selection.$from.marks().find((mark) => mark.type.name === "link");
    setUrl(kind === "link" ? ((link?.attrs["href"] as string | undefined) ?? "") : "");
    setDialogError("");
    setDialog(kind);
  }
  function applyDialog(remove = false) {
    const view = editor.current;
    if (!view) return;
    let tr = view.state.tr;
    if (dialog === "image" && image) {
      if (!decorative && !alt.trim()) {
        setDialogError("Descreva o que esta imagem informa ao leitor.");
        return;
      }
      const node = tr.doc.nodeAt(image.pos);
      if (!node || node.type.name !== "image") return;
      tr = tr.setNodeMarkup(image.pos, undefined, {
        ...node.attrs,
        media: { ...image.media, alt: decorative ? "" : alt.trim() },
      });
    } else {
      if (selection.current) tr.setSelection(selection.current);
      if (dialog === "link") {
        if (!remove && !isDocumentLinkUrl(url.trim())) {
          setDialogError("Informe um endereço completo https:// ou um e-mail com mailto:.");
          return;
        }
        const { from, to, empty } = tr.selection;
        if (empty) {
          setDialogError("Selecione o texto que deve receber ou perder o link.");
          return;
        }
        tr.removeMark(from, to, bodySchema.marks["link"]!);
        if (!remove) tr.addMark(from, to, bodySchema.mark("link", { href: url.trim() }));
      } else {
        const embed = youtubeInput(url);
        if (!embed) {
          setDialogError("Informe um link válido de vídeo do YouTube (https://).");
          return;
        }
        tr.replaceSelectionWith(bodySchema.node("youtube", embed));
      }
    }
    view.dispatch(tr.scrollIntoView());
    setDialog(null);
    view.focus();
  }
  const control =
    "h-10 max-w-full border border-rule bg-background px-2 text-sm disabled:opacity-50";
  return (
    <section aria-label="Escrita do artigo" className="body-editor">
      <label className="mb-3 block text-sm font-semibold" onClick={() => editor.current?.focus()}>
        Corpo
      </label>
      <div role="toolbar" aria-label="Formatação do artigo" className="body-toolbar">
        <select
          aria-label="Formato do parágrafo"
          value={format}
          disabled={disabled}
          className={control}
          onChange={(event) =>
            run(
              formatTextBlock(
                event.target.value === "paragraph" ? null : Number(event.target.value.slice(1)),
              ),
            )
          }
        >
          <option value="paragraph">Parágrafo</option>
          <option value="h2">Subtítulo H2</option>
          <option value="h3">Subtítulo H3</option>
          {[4, 5, 6].includes(Number(format.slice(1))) && (
            <option value={format}>Subtítulo {format.toUpperCase()}</option>
          )}
        </select>
        <button
          type="button"
          className={control}
          aria-label="Negrito"
          aria-pressed={marks.includes("strong")}
          disabled={disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => run(toggleMark(bodySchema.marks["strong"]!))}
        >
          <strong>N</strong>
        </button>
        <button
          type="button"
          className={control}
          aria-label="Itálico"
          aria-pressed={marks.includes("em")}
          disabled={disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => run(toggleMark(bodySchema.marks["em"]!))}
        >
          <em>I</em>
        </button>
        <button
          type="button"
          className={control}
          disabled={disabled}
          onClick={() => openDialog("link")}
        >
          Link
        </button>
        <select
          aria-label="Lista"
          value=""
          disabled={disabled}
          className={control}
          onChange={(event) =>
            run(
              event.target.value === "exit"
                ? liftListItem(bodySchema.nodes["list_item"]!)
                : wrapInList(bodySchema.nodes[event.target.value]!),
            )
          }
        >
          <option value="" disabled>
            Lista
          </option>
          <option value="bullet_list">Com marcadores</option>
          <option value="ordered_list">Numerada</option>
          <option value="exit">Sair da lista</option>
        </select>
        <button
          type="button"
          className={control}
          disabled={disabled}
          onClick={() => run(wrapIn(bodySchema.nodes["blockquote"]!))}
        >
          Citação
        </button>
        <select
          aria-label="Inserir"
          value=""
          disabled={disabled}
          className={control}
          onChange={(event) =>
            event.target.value === "youtube"
              ? openDialog("youtube")
              : run((state, dispatch) => {
                  if (dispatch)
                    dispatch(
                      state.tr
                        .replaceSelectionWith(bodySchema.node("horizontal_rule"))
                        .scrollIntoView(),
                    );
                  return true;
                })
          }
        >
          <option value="" disabled>
            Inserir
          </option>
          <option value="youtube">YouTube</option>
          <option value="rule">Separador</option>
        </select>
      </div>
      {notice && (
        <p role="status" className="border-b border-rule px-4 py-3 text-sm">
          {notice}{" "}
          <button type="button" className="underline" onClick={() => setNotice("")}>
            Entendi
          </button>
        </p>
      )}
      <div ref={mount} />
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
        Cole seu texto mantendo a formatação básica. Imagens existentes preservam descrição e
        legenda; novos uploads ainda não estão disponíveis.
      </p>
      <Dialog
        open={dialog !== null}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
      >
        <DialogContent
          closeLabel="Fechar"
          className="max-w-[min(520px,calc(100vw-32px))] rounded-none shadow-none sm:rounded-none"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            editor.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {dialog === "link"
                ? "Editar link"
                : dialog === "image"
                  ? "Descrição da imagem"
                  : "Inserir YouTube"}
            </DialogTitle>
            <DialogDescription>
              {dialog === "image"
                ? "A descrição e a legenda pertencem apenas a este artigo. O arquivo será exibido quando estiver disponível."
                : dialog === "link"
                  ? "Selecione o texto no artigo e informe o destino do link."
                  : "Cole o endereço do vídeo. Ele será exibido na prévia."}
            </DialogDescription>
          </DialogHeader>
          {dialog === "image" ? (
            <>
              <label className="text-sm">
                Descrição (texto alternativo)
                <textarea
                  aria-label="Descrição da imagem"
                  value={alt}
                  onChange={(event) => setAlt(event.target.value)}
                  disabled={decorative}
                  className="mt-2 min-h-24 w-full border border-rule p-3"
                />
              </label>
              {!image?.media.link && (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={decorative}
                    onChange={(event) => setDecorative(event.target.checked)}
                  />
                  Imagem apenas decorativa
                </label>
              )}
              <p className="text-xs text-muted-foreground">
                Edite a legenda diretamente abaixo da imagem no corpo.
              </p>
            </>
          ) : (
            <label className="text-sm">
              Endereço
              <input
                aria-label="Endereço"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                className="mt-2 w-full border border-rule p-3"
                placeholder="https://"
              />
            </label>
          )}
          {dialogError && (
            <p role="alert" className="text-sm text-destructive">
              {dialogError}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-3">
            {dialog === "link" && (
              <AdminButton type="button" onClick={() => applyDialog(true)}>
                Remover link
              </AdminButton>
            )}
            <AdminButton type="button" primary onClick={() => applyDialog()}>
              Aplicar
            </AdminButton>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
