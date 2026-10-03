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
import { nativeMediaUrl, uploadNativeImage, type MediaReviewChoice } from "../../admin/media";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "../ui/dialog";
import "prosemirror-view/style/prosemirror.css";
import "./body-editor.css";

/** The smallest clean generalization needed to share this editor across
 * Article/Case/Event bodies (image- and embed-capable) and Organization
 * bodies (image-capable, embed-disabled per
 * content/validation/organization-body.ts) — two capability flags rather
 * than scattered per-caller branches. Server-side validation is always the
 * real gate; this only keeps the UI from offering controls the caller
 * cannot legitimately save. */
export type BodyEditorCapabilities = { image: boolean; embed: boolean };
/** Caller-facing copy. Every existing caller (Article/Case/Event) keeps its
 * exact current wording untouched — these are only the defaults, and any
 * caller that omits `copy` gets byte-for-byte the same strings as before
 * this generalization. */
export type BodyEditorCopy = {
  sectionLabel: string;
  fieldLabel: string;
  toolbarLabel: string;
  textboxLabel: string;
  helperText: string;
};
const defaultCapabilities: BodyEditorCapabilities = { image: true, embed: true };
const defaultCopy: BodyEditorCopy = {
  sectionLabel: "Escrita do artigo",
  fieldLabel: "Corpo",
  toolbarLabel: "Formatação do artigo",
  textboxLabel: "Corpo do artigo",
  helperText:
    "Cole seu texto mantendo a formatação básica. Imagens aceitam JPEG, PNG ou WebP de até 10 MB; descrição e legenda pertencem somente a este artigo.",
};

type Props = {
  initial: EditorialDocument;
  disabled: boolean;
  servingOrigin: string;
  review: readonly MediaReviewChoice[];
  onChange: (document: EditorialDocument, seed?: MediaReviewChoice) => void;
  capabilities?: BodyEditorCapabilities;
  copy?: Partial<BodyEditorCopy>;
};
type ImageSelection = { pos: number | null; media: AnyEditorialMediaReference };

export function BodyEditor({
  initial,
  disabled,
  servingOrigin,
  review,
  onChange,
  capabilities = defaultCapabilities,
  copy,
}: Props) {
  const resolvedCopy = { ...defaultCopy, ...copy };
  const copyRef = useRef(resolvedCopy);
  copyRef.current = resolvedCopy;
  const mount = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const callback = useRef(onChange);
  callback.current = onChange;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const reviewRef = useRef(review);
  reviewRef.current = review;
  const pendingSeed = useRef<MediaReviewChoice | undefined>(undefined);
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadInFlight = useRef(false);
  const [notice, setNotice] = useState("");
  const [format, setFormat] = useState("paragraph");
  const [marks, setMarks] = useState<string[]>([]);
  const [dialog, setDialog] = useState<"link" | "youtube" | "image" | null>(null);
  const [url, setUrl] = useState("");
  const [dialogError, setDialogError] = useState("");
  const selection = useRef<Selection | null>(null);
  const [image, setImage] = useState<ImageSelection | null>(null);
  const [alt, setAlt] = useState("");
  const [imageLink, setImageLink] = useState("");
  const [decorative, setDecorative] = useState(false);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [accessibilityConfirmed, setAccessibilityConfirmed] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);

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
        "aria-label": copyRef.current.textboxLabel,
        "aria-multiline": "true",
        spellcheck: "true",
        lang: "pt-BR",
      },
      dispatchTransaction(transaction) {
        // The insertion point captured immediately before a native upload is
        // position-based. Freeze document mutations until that upload settles
        // so the selection cannot become stale while bytes are in flight.
        if ((disabledRef.current || uploadInFlight.current) && transaction.docChanged) return;
        const next = view.state.apply(transaction);
        view.updateState(next);
        const parent = next.selection.$from.parent;
        setFormat(parent.type.name === "heading" ? `h${parent.attrs["level"]}` : "paragraph");
        setMarks((next.storedMarks ?? next.selection.$from.marks()).map((mark) => mark.type.name));
        if (transaction.docChanged) {
          callback.current(fromEditorDocument(next.doc, initial.version), pendingSeed.current);
          pendingSeed.current = undefined;
        }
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
          button.textContent = "Imagem existente · Editar configurações";
          let current = node;
          button.onclick = () => {
            if (!view.editable) return;
            const pos = getPos();
            if (pos === undefined) return;
            const media = current.attrs["media"] as AnyEditorialMediaReference;
            setImage({ pos, media });
            setAlt(media.alt ?? "");
            setImageLink(media.link ?? "");
            setDecorative(media.alt === "" && !media.link);
            const savedReview = reviewRef.current.find(
              (item) => item.target === targetAt(view.state.doc, pos),
            );
            setRightsConfirmed(savedReview?.rightsConfirmed ?? false);
            setAccessibilityConfirmed(savedReview?.accessibilityConfirmed ?? false);
            setDialogError("");
            setDialog("image");
          };
          const caption = document.createElement("figcaption");
          caption.setAttribute("data-placeholder", "Escreva uma legenda, se necessário");
          const media = node.attrs["media"] as AnyEditorialMediaReference;
          if ("mediaId" in media) {
            const preview = document.createElement("img");
            preview.src = nativeMediaUrl(servingOrigin, media.mediaId);
            preview.alt = media.alt ?? "";
            if (media.sourceDimensions) {
              preview.width = media.sourceDimensions.width;
              preview.height = media.sourceDimensions.height;
            }
            preview.loading = "lazy";
            dom.append(preview);
          }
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
  }, [initial, servingOrigin]);

  useEffect(() => {
    editor.current?.setProps({ editable: () => !disabled && !uploading });
  }, [disabled, uploading]);
  function run(command: Command) {
    const view = editor.current;
    if (!view || disabled || uploadInFlight.current) return;
    if (!command(view.state, view.dispatch, view))
      setNotice(
        "Selecione um parágrafo para aplicar este formato. Para sair de uma lista, use Lista → Sair da lista.",
      );
    view.focus();
  }
  function openDialog(kind: "link" | "youtube") {
    const view = editor.current;
    if (!view || disabled || uploadInFlight.current) return;
    selection.current = view.state.selection;
    const link = view.state.selection.$from.marks().find((mark) => mark.type.name === "link");
    setUrl(kind === "link" ? ((link?.attrs["href"] as string | undefined) ?? "") : "");
    setDialogError("");
    setDialog(kind);
  }
  function removeImage() {
    const view = editor.current;
    if (!view || disabled || uploadInFlight.current || !image || image.pos === null) return;
    const node = view.state.doc.nodeAt(image.pos);
    if (!node || node.type.name !== "image") return;
    view.dispatch(view.state.tr.delete(image.pos, image.pos + node.nodeSize).scrollIntoView());
    setDialog(null);
    view.focus();
  }
  function applyDialog(remove = false) {
    const view = editor.current;
    if (!view || disabled || uploadInFlight.current) return;
    let tr = view.state.tr;
    if (dialog === "image" && image) {
      if (!decorative && !alt.trim()) {
        setDialogError("Descreva o que esta imagem informa ao leitor.");
        return;
      }
      const trimmedLink = imageLink.trim();
      if (trimmedLink && !isDocumentLinkUrl(trimmedLink)) {
        setDialogError(
          "Informe um endereço completo https:// para o link da imagem, ou deixe em branco.",
        );
        return;
      }
      const native = "mediaId" in image.media;
      if (native && (!rightsConfirmed || !accessibilityConfirmed)) {
        setDialogError("Confirme a descrição acessível e o direito de uso antes de continuar.");
        return;
      }
      const { link: _existingLink, ...mediaWithoutLink } = image.media;
      const updatedMedia = {
        ...mediaWithoutLink,
        alt: decorative ? "" : alt.trim(),
        ...(trimmedLink ? { link: trimmedLink } : {}),
      };
      let target: string;
      if (image.pos === null) {
        if (selection.current) {
          if (!selection.current.$from.doc.eq(tr.doc)) {
            setDialogError(
              "O texto mudou durante o envio. Feche esta janela e insira a imagem novamente.",
            );
            return;
          }
          tr.setSelection(selection.current);
        }
        tr = tr.replaceSelectionWith(bodySchema.node("image", { media: updatedMedia }));
        target = lastImageTargetBeforeSelection(tr.doc, tr.selection.from);
      } else {
        const node = tr.doc.nodeAt(image.pos);
        if (!node || node.type.name !== "image") return;
        target = targetAt(tr.doc, image.pos);
        tr = tr.setNodeMarkup(image.pos, undefined, { ...node.attrs, media: updatedMedia });
      }
      if ("mediaId" in image.media) {
        const mediaId = image.media.mediaId;
        pendingSeed.current = {
          target,
          mediaId,
          alt: updatedMedia.alt,
          rightsConfirmed,
          accessibilityConfirmed,
        };
      }
    } else {
      if (selection.current) tr.setSelection(selection.current);
      if (dialog === "link") {
        if (!remove && !isDocumentLinkUrl(url.trim())) {
          setDialogError(
            "Informe um endereço completo https://, um e-mail com mailto: ou um telefone com tel:+<código do país e número>.",
          );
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
  const editingDisabled = disabled || uploading;
  return (
    <section aria-label={resolvedCopy.sectionLabel} className="body-editor">
      <label className="mb-3 block text-sm font-semibold" onClick={() => editor.current?.focus()}>
        {resolvedCopy.fieldLabel}
      </label>
      {capabilities.image && (
        <input
          ref={fileInput}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          aria-label="Selecionar imagem"
          disabled={editingDisabled}
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file || !editor.current || disabled || uploadInFlight.current) return;
            selection.current = editor.current.state.selection;
            uploadInFlight.current = true;
            setUploading(true);
            setUploadProgress(0);
            try {
              const result = await uploadNativeImage(file, setUploadProgress);
              setImage({
                pos: null,
                media: {
                  role: "body",
                  source: "native",
                  mediaId: result.mediaId,
                  alt: "",
                  caption: [],
                  sourceDimensions: { width: result.width, height: result.height },
                },
              });
              setAlt("");
              setImageLink("");
              setDecorative(false);
              setRightsConfirmed(false);
              setAccessibilityConfirmed(false);
              setDialogError("");
              setDialog("image");
            } catch (cause) {
              setNotice(
                cause instanceof Error ? cause.message : "Não foi possível enviar a imagem.",
              );
            } finally {
              uploadInFlight.current = false;
              setUploading(false);
              setUploadProgress(null);
            }
          }}
        />
      )}
      <div role="toolbar" aria-label={resolvedCopy.toolbarLabel} className="body-toolbar">
        <select
          aria-label="Formato do parágrafo"
          value={format}
          disabled={editingDisabled}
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
          disabled={editingDisabled}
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
          disabled={editingDisabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => run(toggleMark(bodySchema.marks["em"]!))}
        >
          <em>I</em>
        </button>
        <button
          type="button"
          className={control}
          disabled={editingDisabled}
          onClick={() => openDialog("link")}
        >
          Link
        </button>
        <select
          aria-label="Lista"
          value=""
          disabled={editingDisabled}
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
          disabled={editingDisabled}
          onClick={() => run(wrapIn(bodySchema.nodes["blockquote"]!))}
        >
          Citação
        </button>
        <select
          aria-label="Inserir"
          value=""
          disabled={editingDisabled}
          className={control}
          onChange={(event) =>
            event.target.value === "image"
              ? fileInput.current?.click()
              : event.target.value === "youtube"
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
          {capabilities.image && <option value="image">Imagem</option>}
          {capabilities.embed && <option value="youtube">YouTube</option>}
          <option value="rule">Separador</option>
        </select>
      </div>
      {capabilities.image && uploading && (
        <p role="status" className="border-b border-rule px-4 py-3 text-sm">
          Enviando imagem{uploadProgress === null ? "…" : `… ${uploadProgress}%`}
        </p>
      )}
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
        {resolvedCopy.helperText}
      </p>
      <Dialog
        open={dialog !== null}
        onOpenChange={(open) => {
          if (!open && !disabled && !uploadInFlight.current) setDialog(null);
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
                  ? "Configurações da imagem"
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
                  onChange={(event) => {
                    setAlt(event.target.value);
                    setAccessibilityConfirmed(false);
                  }}
                  disabled={decorative || editingDisabled}
                  className="mt-2 min-h-24 w-full border border-rule p-3"
                />
              </label>
              <label className="text-sm">
                Link ao clicar na imagem (opcional)
                <input
                  aria-label="Link ao clicar na imagem"
                  value={imageLink}
                  disabled={editingDisabled}
                  onChange={(event) => {
                    const value = event.target.value;
                    setImageLink(value);
                    if (value.trim()) setDecorative(false);
                    setAccessibilityConfirmed(false);
                  }}
                  className="mt-2 w-full border border-rule p-3"
                  placeholder="https://"
                />
              </label>
              {!imageLink.trim() && (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={decorative}
                    disabled={editingDisabled}
                    onChange={(event) => {
                      setDecorative(event.target.checked);
                      setAccessibilityConfirmed(false);
                    }}
                  />
                  Imagem apenas decorativa
                </label>
              )}
              {image && "mediaId" in image.media && (
                <>
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={accessibilityConfirmed}
                      disabled={editingDisabled}
                      onChange={(event) => setAccessibilityConfirmed(event.target.checked)}
                    />
                    {decorative
                      ? "Revisei a imagem e confirmo que ela é apenas decorativa e não exige descrição textual."
                      : "Revisei a descrição para que a imagem seja compreensível sem vê-la."}
                  </label>
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={rightsConfirmed}
                      disabled={editingDisabled}
                      onChange={(event) => setRightsConfirmed(event.target.checked)}
                    />
                    Confirmo que a MM Editorial tem direito de usar esta imagem.
                  </label>
                </>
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
                disabled={editingDisabled}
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
              <AdminButton
                type="button"
                disabled={editingDisabled}
                onClick={() => applyDialog(true)}
              >
                Remover link
              </AdminButton>
            )}
            {dialog === "image" && image?.pos !== null && (
              <AdminButton
                type="button"
                className="text-destructive"
                disabled={editingDisabled}
                onClick={removeImage}
              >
                Remover imagem
              </AdminButton>
            )}
            <AdminButton
              type="button"
              primary
              disabled={editingDisabled}
              onClick={() => applyDialog()}
            >
              Aplicar
            </AdminButton>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function targetAt(doc: import("prosemirror-model").Node, pos: number) {
  let target = "";
  doc.forEach((_node, offset, index) => {
    if (offset === pos) target = `body.blocks.${index}.media`;
  });
  if (!target) throw new Error("Image target unavailable");
  return target;
}

function lastImageTargetBeforeSelection(
  doc: import("prosemirror-model").Node,
  selectionPosition: number,
) {
  let target = "";
  doc.forEach((node, offset, index) => {
    if (offset < selectionPosition && node.type.name === "image")
      target = `body.blocks.${index}.media`;
  });
  if (!target) throw new Error("Inserted image target unavailable");
  return target;
}
