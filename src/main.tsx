import {
  Component,
  Fragment,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowDownToLine,
  Clock,
  Grid2X2,
  Search,
  Star,
  X,
  GitFork,
  CornerDownLeft,
  Monitor,
  Moon,
  Sun,
  ArrowLeft,
  ArrowUpRight,
  Command,
  File,
  ChevronDown,
  ChevronUp,
  ListOrdered,
} from "lucide-react";
import "@fontsource/barlow-condensed/latin-700.css";
import "@fontsource-variable/dm-sans";
import "@fontsource/ibm-plex-mono/latin-400.css";
import {
  accepts,
  categories,
  studios,
  tools,
  type Category,
  type Lang,
  type Tool,
} from "./registry";
import { size, tr } from "./shared";
import "./style.css";

const empty: File[] = [];
const keys = Object.keys(categories) as Category[];
const favoriteLimit = 6;
type Filter = Category | "all" | "favorites" | "recent";
function MenuToolLabel({ tool, lang }: { tool: Tool; lang: Lang }) {
  const { icon: Icon, color } = categories[tool.category];
  return (
    <>
      <span
        className="menu-tool-icon"
        style={{ "--tool-color": color } as React.CSSProperties}
      >
        <Icon size={17} />
      </span>
      <span className="menu-tool-copy">
        <strong>{tool.title[lang]}</strong>
        <small>{tool.detail[lang]}</small>
      </span>
      <CornerDownLeft className="menu-enter" size={15} />
    </>
  );
}
function usePreference<T>(key: string, initial: T) {
  const [value, set] = useState<T>(() => {
    try {
      return JSON.parse(localStorage.getItem("dt:" + key) ?? "null") ?? initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("dt:" + key, JSON.stringify(value));
    } catch {
      /* Storage is optional. */
    }
  }, [key, value]);
  return [value, set] as const;
}
const currentRoute = () => location.hash.slice(2);
class ToolBoundary extends Component<
  { children: ReactNode; lang: Lang },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div role="alert" className="error">
        {tr(
          this.props.lang,
          "The workspace could not load. Reopen it or refresh the page.",
          "Der Arbeitsbereich konnte nicht geladen werden. Öffne ihn erneut oder lade die Seite neu.",
        )}
      </div>
    ) : (
      this.props.children
    );
  }
}
function App() {
  const [lang, setLang] = usePreference<Lang>(
    "language",
    navigator.language.startsWith("de") ? 1 : 0,
  );
  const [theme, setTheme] = usePreference("theme", "dark");
  const [favorites, setFavorites] = usePreference<string[]>("favorites", []);
  const [categoryOrder, setCategoryOrder] = usePreference<Category[]>(
    "category-order",
    keys,
  );
  const [editingOrder, setEditingOrder] = useState(false);
  const [showFavoriteLimit, setShowFavoriteLimit] = useState(false);
  const [recent, setRecent] = usePreference<string[]>("recent", []);
  const [route, setRoute] = useState(currentRoute);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [command, setCommand] = useState(false);
  const [index, setIndex] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const drawer = useRef<HTMLDialogElement>(null);
  const picker = useRef<HTMLDialogElement>(null);
  const commandInput = useRef<HTMLInputElement>(null);
  const [incoming, setIncoming] = useState<{
    id: string;
    files: File[];
    version: string;
  }>();
  const [pending, setPending] = useState<File[]>([]);
  const active = tools.find((tool) => tool.id === route);
  const t = (en: string, de: string) => tr(lang, en, de);
  useEffect(() => {
    function hash() {
      setRoute(currentRoute());
      window.scrollTo(0, 0);
    }
    window.addEventListener("hashchange", hash);
    return () => window.removeEventListener("hashchange", hash);
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang ? "de" : "en";
    document.documentElement.dataset.theme = theme;
  }, [lang, theme]);
  useEffect(() => {
    document.title = active
      ? `${active.title[lang]} · David's Tools`
      : "David's Tools";
    if (active)
      setRecent((items) =>
        [active.id, ...items.filter((id) => id !== active.id)].slice(0, 15),
      );
  }, [active, lang, setRecent]);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (!picker.current?.open) {
          setQuery("");
          setCommand((open) => !open);
        }
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  useEffect(() => {
    if (command) {
      drawer.current?.showModal();
      commandInput.current?.focus();
    } else drawer.current?.close();
  }, [command]);
  useEffect(() => {
    if (pending.length) picker.current?.showModal();
    else picker.current?.close();
  }, [pending]);
  useEffect(() => setIndex(0), [query, command]);
  function open(tool: Tool, files?: File[]) {
    if (files)
      setIncoming({ id: tool.id, files, version: crypto.randomUUID() });
    else if (active?.id !== tool.id) setIncoming(undefined);
    setPending([]);
    setCommand(false);
    setQuery("");
    location.hash = "/" + tool.id;
  }
  function receive(files: File[]) {
    if (files.length) {
      setCommand(false);
      setPending(files);
    }
  }
  function star(id: string) {
    if (!favorites.includes(id) && favorites.length >= favoriteLimit) {
      setShowFavoriteLimit(true);
      return;
    }
    setShowFavoriteLimit(false);
    setFavorites((items) =>
      items.includes(id) ? items.filter((item) => item !== id) : [...items, id],
    );
  }
  const orderedCategories = [...new Set([...categoryOrder, ...keys])].filter(
    (category) => keys.includes(category),
  );
  function moveCategory(index: number, offset: number) {
    const next = [...orderedCategories];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    setCategoryOrder(next);
  }
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const matches = tools.filter((tool) => {
    const haystack = [
      tool.id,
      ...tool.title,
      ...tool.detail,
      ...categories[tool.category].title,
    ]
      .join(" ")
      .toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
  const visible =
    filter === "recent" || filter === "favorites"
      ? (filter === "recent" ? recent : favorites).flatMap((id) =>
          matches.filter((tool) => tool.id === id),
        )
      : orderedCategories
          .filter((category) => filter === "all" || category === filter)
          .flatMap((category) =>
            matches.filter((tool) => tool.category === category),
          );
  const suggestions = tools
    .filter(
      (tool) => pending.length && pending.every((file) => accepts(tool, file)),
    )
    .toSorted((a, b) => Number(a.accepts === "*") - Number(b.accepts === "*"));
  const featured = orderedCategories.flatMap((category) =>
    tools.filter(
      (tool) => tool.category === category && tool.id.endsWith("-studio"),
    ),
  );
  const pinned = favorites
    .slice(0, favoriteLimit)
    .flatMap((id) => tools.filter((tool) => tool.id === id));
  const nav = [
    {
      id: "all",
      icon: Grid2X2,
      label: t("All tools", "Alle Werkzeuge"),
      count: tools.length,
      color: undefined,
    },
    ...orderedCategories.map((id) => ({
      id,
      icon: categories[id].icon,
      color: categories[id].color,
      label: categories[id].title[lang],
      count: tools.filter((tool) => tool.category === id).length,
    })),
    {
      id: "favorites",
      icon: Star,
      label: t("Favorites", "Favoriten"),
      count: favorites.length,
      color: undefined,
    },
    {
      id: "recent",
      icon: Clock,
      label: t("Recent", "Zuletzt verwendet"),
      count: recent.length,
      color: undefined,
    },
  ];
  const ThemeIcon = theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;
  const Studio = active && studios[active.category];
  const wideWorkspace =
    active &&
    (featured.includes(active) ||
      active.id === "pdf-edit-text" ||
      active.id === "pdf-replace-region");
  return (
    <div
      className="tools-app"
      onDragEnter={(event) => {
        if (event.dataTransfer.types.includes("Files")) {
          event.preventDefault();
          dragDepth.current++;
          setDragging(true);
        }
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (!dragDepth.current) setDragging(false);
      }}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) event.preventDefault();
      }}
      onDrop={(event) => {
        if (event.dataTransfer.files.length) {
          event.preventDefault();
          dragDepth.current = 0;
          setDragging(false);
          receive([...event.dataTransfer.files]);
        }
      }}
    >
      <header className="top">
        <div className="top-inner">
          <a
            className="brand"
            href="#/"
            onClick={() => {
              setIncoming(undefined);
              setQuery("");
              setFilter("all");
            }}
          >
            David’s Tools
          </a>
          <div className="top-actions">
            <button
              className="finder"
              onClick={() => {
                setQuery("");
                setCommand(true);
              }}
            >
              <Search size={16} />
              <span>{t("Find a tool", "Werkzeug finden")}</span>
              <kbd>
                <Command size={11} /> K
              </kbd>
            </button>
            <button
              title={t("Change theme", "Farbschema ändern")}
              aria-label={t("Change theme", "Farbschema ändern")}
              onClick={() =>
                setTheme(
                  theme === "system"
                    ? "light"
                    : theme === "light"
                      ? "dark"
                      : "system",
                )
              }
            >
              <ThemeIcon size={17} />
            </button>
            <button
              title={t("Change language", "Sprache ändern")}
              onClick={() => setLang(lang ? 0 : 1)}
            >
              {lang ? "EN" : "DE"}
            </button>
            <a
              className="source"
              href="https://github.com/david-x3d/davids-tools"
              aria-label="GitHub"
            >
              <GitFork size={17} />
            </a>
          </div>
        </div>
      </header>
      {active && Studio ? (
        <main
          className={`workspace frame${wideWorkspace ? " workspace-wide" : ""}`}
        >
          <div className="workspace-nav no-print">
            <a
              className="back"
              href="#/"
              onClick={() => setIncoming(undefined)}
            >
              <ArrowLeft size={16} />
              {t("All tools", "Alle Werkzeuge")}
            </a>
            <button
              aria-pressed={favorites.includes(active.id)}
              aria-label={t("Toggle favorite", "Favorit umschalten")}
              onClick={() => star(active.id)}
            >
              <Star size={19} />
            </button>
          </div>
          <div className="workspace-heading">
            <h1>{active.title[lang]}</h1>
            <p>{active.detail[lang]}</p>
          </div>
          <div className="workspace-body">
            <ToolBoundary key={active.id} lang={lang}>
              <Suspense
                fallback={
                  <p role="status">
                    {t("Loading tool…", "Werkzeug wird geladen…")}
                  </p>
                }
              >
                <Studio
                  key={
                    incoming?.id === active.id ? incoming.version : active.id
                  }
                  tool={active}
                  files={incoming?.id === active.id ? incoming.files : empty}
                  lang={lang}
                  transfer={receive}
                  openTool={(id, files) => {
                    const target = tools.find((tool) => tool.id === id);
                    if (target) open(target, files);
                  }}
                />
              </Suspense>
            </ToolBoundary>
          </div>
        </main>
      ) : (
        <main className="frame home">
          <section
            className="front"
            aria-label={t(
              "Find a tool or choose files",
              "Werkzeug oder Dateien wählen",
            )}
          >
            <div className="intro">
              <div className="home-identity">
                <h1>David’s Tools</h1>
              </div>
              <div className="searchbox">
                <Search size={22} />
                <input
                  aria-label={t("Search tools", "Werkzeuge suchen")}
                  placeholder={t("Search tools…", "Werkzeuge suchen…")}
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setFilter("all");
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && query && visible[0])
                      open(visible[0]);
                  }}
                />
                {query && (
                  <button
                    aria-label={t("Clear search", "Suche leeren")}
                    onClick={() => setQuery("")}
                  >
                    <X size={17} />
                  </button>
                )}
              </div>
            </div>
            <label className="intake">
              <ArrowDownToLine
                className="intake-icon"
                size={18}
                aria-hidden="true"
              />
              <span className="intake-copy">
                <strong>
                  {t("Open local files", "Lokale Dateien öffnen")}
                </strong>
                <small>
                  {t(
                    "Drop files here to find compatible tools",
                    "Dateien hier ablegen, um passende Werkzeuge zu finden",
                  )}
                </small>
              </span>
              <span className="intake-action">
                {t("Choose files", "Dateien wählen")}
              </span>
              <input
                type="file"
                multiple
                onChange={(event) => {
                  receive([...(event.target.files ?? [])]);
                  event.target.value = "";
                }}
              />
            </label>
          </section>
          {!query && filter === "all" && pinned.length > 0 && (
            <section className="pinned" aria-labelledby="pinned-heading">
              <h2 id="pinned-heading">{t("Favorites", "Favoriten")}</h2>
              <ul>
                {pinned.map((tool) => {
                  const Icon = categories[tool.category].icon;
                  return (
                    <li key={tool.id}>
                      <a
                        href={`#/${tool.id}`}
                        onClick={(event) => {
                          event.preventDefault();
                          open(tool);
                        }}
                      >
                        <Icon size={16} aria-hidden="true" />
                        {tool.title[lang]}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {!query && filter === "all" && (
            <section className="studios" aria-label={t("Studios", "Studios")}>
              {featured.map((tool) => {
                const { icon: Icon, color } = categories[tool.category];
                return (
                  <a
                    key={tool.id}
                    href={`#/${tool.id}`}
                    onClick={(event) => {
                      event.preventDefault();
                      open(tool);
                    }}
                    style={{ "--tool-color": color } as React.CSSProperties}
                  >
                    <Icon size={23} />
                    <span>
                      <strong>{tool.title[lang]}</strong>
                      <small>{tool.detail[lang]}</small>
                    </span>
                    <span className="studio-open">
                      {t("Open", "Öffnen")} <ArrowUpRight size={14} />
                    </span>
                  </a>
                );
              })}
            </section>
          )}
          <div className="directory">
            <nav
              className="filters"
              aria-label={t("Tool categories", "Werkzeugkategorien")}
            >
              {nav.map(({ id, icon: Icon, label, count, color }) => (
                <button
                  key={id}
                  aria-pressed={filter === id}
                  style={{ "--tool-color": color } as React.CSSProperties}
                  onClick={() => {
                    setFilter(id as Filter);
                    setQuery("");
                  }}
                >
                  <span className="filter-icon">
                    <Icon size={17} />
                  </span>
                  <span>{label}</span>
                  <small>{count}</small>
                </button>
              ))}
            </nav>
            <div className="category-settings">
              <button
                className="category-toggle"
                aria-expanded={editingOrder}
                aria-controls="category-order"
                onClick={() => setEditingOrder(!editingOrder)}
              >
                <ListOrdered size={16} />
                {t("Reorder categories", "Kategorien sortieren")}
              </button>
              <ol id="category-order" hidden={!editingOrder}>
                {orderedCategories.map((category, position) => {
                  const { icon: Icon, title } = categories[category];
                  return (
                    <li key={category}>
                      <Icon size={16} aria-hidden="true" />
                      <span>{title[lang]}</span>
                      <button
                        disabled={position === 0}
                        aria-label={t(
                          `Move ${title[lang]} up`,
                          `${title[lang]} nach oben`,
                        )}
                        onClick={() => moveCategory(position, -1)}
                      >
                        <ChevronUp size={16} />
                      </button>
                      <button
                        disabled={position === orderedCategories.length - 1}
                        aria-label={t(
                          `Move ${title[lang]} down`,
                          `${title[lang]} nach unten`,
                        )}
                        onClick={() => moveCategory(position, 1)}
                      >
                        <ChevronDown size={16} />
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
            <section className="catalog">
              <div className="catalog-head">
                <h2>
                  {query
                    ? t("Search results", "Suchergebnisse")
                    : nav.find((item) => item.id === filter)?.label}
                </h2>
                <span>
                  {visible.length}
                  {filter === "favorites" &&
                    visible.length <= favoriteLimit &&
                    ` / ${favoriteLimit}`}
                </span>
              </div>
              {visible.length ? (
                visible.map((tool, index) => {
                  const {
                    icon: Icon,
                    color,
                    title,
                  } = categories[tool.category];
                  const startsGroup =
                    filter === "all" &&
                    !query &&
                    visible[index - 1]?.category !== tool.category;
                  return (
                    <Fragment key={tool.id}>
                      {startsGroup && (
                        <h3
                          className="catalog-group"
                          style={
                            { "--tool-color": color } as React.CSSProperties
                          }
                        >
                          <Icon size={17} />
                          {title[lang]}
                        </h3>
                      )}
                      <div className="tool-row">
                        <a
                          href={`#/${tool.id}`}
                          onClick={(event) => {
                            event.preventDefault();
                            open(tool);
                          }}
                        >
                          <span
                            className="tool-icon"
                            style={
                              { "--tool-color": color } as React.CSSProperties
                            }
                          >
                            <Icon size={19} />
                          </span>
                          <span>
                            <strong>{tool.title[lang]}</strong>
                            <small>{tool.detail[lang]}</small>
                          </span>
                          <ArrowUpRight
                            className="row-open"
                            size={16}
                            aria-hidden="true"
                          />
                        </a>
                        <button
                          aria-pressed={favorites.includes(tool.id)}
                          aria-label={`${t("Toggle favorite", "Favorit umschalten")} · ${tool.title[lang]}`}
                          onClick={() => star(tool.id)}
                        >
                          <Star size={17} />
                        </button>
                      </div>
                    </Fragment>
                  );
                })
              ) : (
                <p className="empty">
                  {filter === "favorites"
                    ? t(
                        "Star any tool to save it here.",
                        "Markiere Werkzeuge mit einem Stern.",
                      )
                    : filter === "recent"
                      ? t(
                          "Opened tools will appear here.",
                          "Geöffnete Werkzeuge erscheinen hier.",
                        )
                      : t("No matching tools.", "Keine passenden Werkzeuge.")}
                </p>
              )}
            </section>
          </div>
        </main>
      )}
      <dialog
        ref={drawer}
        className="tool-menu"
        aria-label={t("Find a tool", "Werkzeug finden")}
        onClose={() => {
          setCommand(false);
          setQuery("");
        }}
      >
        <div className="modal-search">
          <Search size={21} />
          <input
            ref={commandInput}
            aria-label={t("Search tools", "Werkzeuge suchen")}
            placeholder={t("Search tools…", "Werkzeuge suchen…")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                const next = Math.max(
                  0,
                  Math.min(
                    matches.length - 1,
                    index + (event.key === "ArrowDown" ? 1 : -1),
                  ),
                );
                setIndex(next);
                drawer.current
                  ?.querySelectorAll("li")
                  [next]?.scrollIntoView({ block: "nearest" });
              }
              if (event.key === "Enter" && matches[index]) open(matches[index]);
            }}
          />
          <button
            aria-label={t("Close", "Schließen")}
            onClick={() => setCommand(false)}
          >
            <X size={19} />
          </button>
        </div>
        <ul className="command-list">
          {matches.map((tool, i) => (
            <li key={tool.id}>
              <button
                className={index === i ? "selected" : ""}
                onClick={() => open(tool)}
              >
                <MenuToolLabel tool={tool} lang={lang} />
              </button>
            </li>
          ))}
        </ul>
        {!matches.length && (
          <p className="empty">
            {t("No matching tools.", "Keine passenden Werkzeuge.")}
          </p>
        )}
        <div className="menu-keys" aria-hidden="true">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> {t("Select", "Auswählen")}
          </span>
          <span>
            <kbd>↵</kbd> {t("Open", "Öffnen")}
          </span>
          <span>
            <kbd>Esc</kbd> {t("Close", "Schließen")}
          </span>
        </div>
      </dialog>
      <dialog
        ref={picker}
        className="tool-menu"
        aria-label={t("Open with", "Öffnen mit")}
        onClose={() => setPending([])}
      >
        <div className="modal-title">
          <h2>{t("Open with", "Öffnen mit")}</h2>
          <button
            aria-label={t("Close", "Schließen")}
            onClick={() => setPending([])}
          >
            <X size={19} />
          </button>
        </div>
        <ul className="drop-list">
          {pending.map((file, i) => (
            <li key={i}>
              <File size={16} aria-hidden="true" />
              <span>{file.name}</span>
              <small>{size(file.size)}</small>
            </li>
          ))}
        </ul>
        <ul className="command-list">
          {suggestions.map((tool) => (
            <li key={tool.id}>
              <button onClick={() => open(tool, pending)}>
                <MenuToolLabel tool={tool} lang={lang} />
              </button>
            </li>
          ))}
        </ul>
      </dialog>
      {dragging && (
        <div className="drag-overlay">
          <ArrowDownToLine size={42} />
          {t("Drop files here", "Dateien hier ablegen")}
        </div>
      )}
      {showFavoriteLimit && (
        <div className="favorite-notice">
          <span role="status">
            {t(
              "Your favorites are full. Remove one to add another.",
              "Deine Favoritenliste ist voll. Entferne einen Favoriten, um einen neuen hinzuzufügen.",
            )}
          </span>
          <button
            aria-label={t("Dismiss", "Schließen")}
            onClick={() => setShowFavoriteLimit(false)}
          >
            <X size={16} />
          </button>
        </div>
      )}
      <footer className="frame">
        <span>David’s Tools</span>
        <a href="https://github.com/david-x3d/davids-tools">
          {t("Source code", "Quellcode")}
        </a>
      </footer>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker
      .register(import.meta.env.BASE_URL + "sw.js")
      .catch(() => undefined);
  });
}
