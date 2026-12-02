import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, CornerDownRight, Plus, Trash2 } from "lucide-react";
import { Button } from "@/Components/Common/Button";
import { cn } from "@/Utils/Lib/utils";

// TREE texts (Admin_44): an outline of headings, each { title, body?,
// children? }, stored in the text's `content` as a JSON string. Used for
// financial education and FAQs; the USSD shows one level at a time.
export const TREE_LIMITS = { max_depth: 6, max_nodes: 1000, max_title: 120, max_body: 4000 };

let seq = 0;
const withIds = (nodes) => (Array.isArray(nodes) ? nodes : []).map((n) => ({ id: ++seq, title: String(n?.title ?? ""), body: String(n?.body ?? ""), children: withIds(n?.children) }));
const strip = (nodes) =>
  nodes.map((n) => ({ title: n.title, ...(n.body.trim() ? { body: n.body } : {}), ...(n.children.length ? { children: strip(n.children) } : {}) }));

// The stored JSON as an outline; `null` when the content is not a tree.
export function parseTree(content) {
  if (!String(content ?? "").trim()) return [];
  try {
    const value = JSON.parse(content);
    return Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

const count = (nodes) => nodes.reduce((n, x) => n + 1 + count(x.children), 0);
const depthOf = (nodes) => nodes.reduce((d, x) => Math.max(d, 1 + depthOf(x.children)), 0);
// Path ("1.2") and node of every heading, depth-first.
const flatten = (nodes, prefix = "", depth = 1, out = []) => {
  nodes.forEach((n, i) => {
    const path = prefix ? `${prefix}.${i + 1}` : String(i + 1);
    out.push({ node: n, path, depth });
    flatten(n.children, path, depth + 1, out);
  });
  return out;
};
// Copy of the tree with `fn(siblings, index)` applied where the node with `id` sits.
const edit = (nodes, id, fn) => {
  const at = nodes.findIndex((n) => n.id === id);
  if (at >= 0) return fn([...nodes], at);
  return nodes.map((n) => ({ ...n, children: edit(n.children, id, fn) }));
};

export function DocumentTreeEditor({ content, onChange, limits: given }) {
  const { t } = useTranslation("documents");
  const limits = { ...TREE_LIMITS, ...(given ?? {}) };
  const parsed = useMemo(() => parseTree(content), [content]);
  // The editor keeps ids on its own copy; the parent holds the JSON string.
  const [tree, setTree] = useState(() => withIds(parsed ?? []));
  // A new content from outside (another text loaded) refills the editor.
  const [seen, setSeen] = useState(content);
  if (content !== seen) {
    setSeen(content);
    setTree(withIds(parseTree(content) ?? []));
  }
  const [selected, setSelected] = useState(null);
  const [closed, setClosed] = useState(() => new Set());

  const commit = (next) => {
    setTree(next);
    const json = JSON.stringify(strip(next));
    setSeen(json);
    onChange(json);
  };
  const rows = flatten(tree);
  const current = rows.find((r) => r.node.id === selected);
  const total = count(tree);
  const full = total >= limits.max_nodes;
  const tooDeep = current && current.depth >= limits.max_depth;
  const blank = () => ({ id: ++seq, title: "", body: "", children: [] });

  const addHeading = () => {
    const n = blank();
    commit([...tree, n]);
    setSelected(n.id);
  };
  const addChild = () => {
    const n = blank();
    commit(edit(tree, selected, (sib, i) => { sib[i] = { ...sib[i], children: [...sib[i].children, n] }; return sib; }));
    setClosed((c) => { const s = new Set(c); s.delete(selected); return s; });
    setSelected(n.id);
  };
  const remove = () => {
    commit(edit(tree, selected, (sib, i) => { sib.splice(i, 1); return sib; }));
    setSelected(null);
  };
  const move = (step) =>
    commit(edit(tree, selected, (sib, i) => {
      const j = i + step;
      if (j < 0 || j >= sib.length) return sib;
      [sib[i], sib[j]] = [sib[j], sib[i]];
      return sib;
    }));
  const patch = (fields) => commit(edit(tree, selected, (sib, i) => { sib[i] = { ...sib[i], ...fields }; return sib; }));
  const siblings = current ? (current.path.includes(".") ? rows.find((r) => r.path === current.path.split(".").slice(0, -1).join("."))?.node.children : tree) : [];
  const index = current ? siblings.findIndex((n) => n.id === selected) : -1;
  const hidden = (path) => rows.some((r) => closed.has(r.node.id) && path.startsWith(`${r.path}.`));

  return (
    <div className="mt-1 rounded-xl border border-border">
      {parsed === null && <p className="border-b border-border bg-amber-50 px-3 py-2 text-xs text-amber-800">{t("treeNotJson")}</p>}
      <div className="flex flex-wrap items-center gap-2 border-b border-border p-2">
        <Button size="xs" icon={Plus} disabled={full} disabledReason={t("treeFull", { max: limits.max_nodes })} onClick={addHeading}>
          {t("treeAddHeading")}
        </Button>
        <Button size="xs" variant="secondary" icon={CornerDownRight} disabled={!current || full || tooDeep} disabledReason={!current ? t("treePickFirst") : full ? t("treeFull", { max: limits.max_nodes }) : t("treeTooDeep", { max: limits.max_depth })} onClick={addChild}>
          {t("treeAddChild")}
        </Button>
        <Button size="xs" variant="secondary" icon={ArrowUp} disabled={!current || index <= 0} disabledReason={!current ? t("treePickFirst") : t("treeFirst")} onClick={() => move(-1)}>
          {t("treeUp")}
        </Button>
        <Button size="xs" variant="secondary" icon={ArrowDown} disabled={!current || index >= siblings.length - 1} disabledReason={!current ? t("treePickFirst") : t("treeLast")} onClick={() => move(1)}>
          {t("treeDown")}
        </Button>
        <Button size="xs" variant="secondary" icon={Trash2} disabled={!current} disabledReason={t("treePickFirst")} onClick={remove}>
          {t("treeDelete")}
        </Button>
        <span className="ml-auto text-[10px] tabular-nums text-muted-foreground">{t("treeCount", { count: total, max: limits.max_nodes, depth: depthOf(tree), maxDepth: limits.max_depth })}</span>
      </div>
      <div className="grid md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <ul className="max-h-96 overflow-auto border-b border-border p-2 md:border-b-0 md:border-r">
          {!rows.length && <li className="p-3 text-xs text-muted-foreground">{t("treeEmpty")}</li>}
          {rows.filter((r) => !hidden(r.path)).map(({ node, path, depth }) => {
            const empty = !node.body.trim() && !node.children.length;
            return (
              <li key={node.id} style={{ paddingLeft: `${(depth - 1) * 14}px` }}>
                <div className={cn("flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs", node.id === selected ? "bg-primary/15 font-semibold" : "hover:bg-muted")}>
                  {node.children.length ? (
                    <button type="button" aria-label={t(closed.has(node.id) ? "treeExpand" : "treeCollapse")} onClick={() => setClosed((c) => { const s = new Set(c); if (s.has(node.id)) s.delete(node.id); else s.add(node.id); return s; })} className="text-muted-foreground">
                      {closed.has(node.id) ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                    </button>
                  ) : (
                    <span className="w-[13px]" />
                  )}
                  <button type="button" onClick={() => setSelected(node.id)} className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
                    <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{path}</span>
                    <span className={cn("truncate", !node.title.trim() && "italic text-muted-foreground")}>{node.title.trim() || t("treeUntitled")}</span>
                    {empty && <span title={t("treeNeedsText")} className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" />}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="space-y-3 p-3">
          {!current ? (
            <p className="text-xs text-muted-foreground">{t("treePickHint")}</p>
          ) : (
            <>
              <label className="block text-xs font-semibold text-muted-foreground">
                {t("treeTitle", { path: current.path })}
                <input value={current.node.title} maxLength={limits.max_title} onChange={(e) => patch({ title: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-primary" />
                <span className="mt-0.5 block text-right text-[10px] font-normal tabular-nums">{current.node.title.length}/{limits.max_title}</span>
              </label>
              <label className="block text-xs font-semibold text-muted-foreground">
                {t("treeText")}
                <textarea value={current.node.body} maxLength={limits.max_body} onChange={(e) => patch({ body: e.target.value })} className="mt-1 min-h-40 w-full resize-y rounded-xl border border-border bg-card p-3 text-sm text-foreground outline-none focus:border-primary" />
                <span className="mt-0.5 flex justify-between text-[10px] font-normal">
                  <span className={current.node.body.length > 300 ? "text-amber-700" : ""}>{current.node.body.length > 300 ? t("treeLongForUssd") : ""}</span>
                  <span className="tabular-nums">{current.node.body.length}/{limits.max_body}</span>
                </span>
              </label>
              {!current.node.body.trim() && !current.node.children.length && <p className="text-xs text-red-700">{t("treeNeedsText")}</p>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function TreeNode({ n, path }) {
  return (
    <li className="mt-2">
      <p className="text-sm font-semibold">
        <span className="mr-1.5 font-mono text-[10px] text-muted-foreground">{path}</span>
        {n.title}
      </p>
      {n.body && <p className="mt-0.5 whitespace-pre-wrap text-sm text-muted-foreground">{n.body}</p>}
      {Array.isArray(n.children) && n.children.length > 0 && (
        <ul className="ml-4 border-l border-border pl-3">
          {n.children.map((c, i) => (
            <TreeNode key={i} n={c} path={`${path}.${i + 1}`} />
          ))}
        </ul>
      )}
    </li>
  );
}

// A TREE text, read only: the headings as an indented outline.
export function DocumentTreeView({ content }) {
  const { t } = useTranslation("documents");
  const nodes = parseTree(content);
  if (nodes === null) return <pre className="whitespace-pre-wrap break-words text-xs">{content}</pre>;
  return (
    <div className="max-h-[60vh] overflow-auto rounded-xl border border-border bg-muted/30 p-3">
      {nodes.length ? (
        <ul>
          {nodes.map((n, i) => (
            <TreeNode key={i} n={n} path={String(i + 1)} />
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">{t("treeEmpty")}</p>
      )}
    </div>
  );
}
