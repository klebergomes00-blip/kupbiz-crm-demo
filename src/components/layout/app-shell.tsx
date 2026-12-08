"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  ChevronRight,
  Menu,
  X,
  Search,
  ShieldCheck,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  Command,
} from "lucide-react";
import { modules } from "@/config/modules";
import { GlassButton } from "@/components/ui/glass-button";
import { GlassInput } from "@/components/ui/glass-input";
import { StatusBadge } from "@/components/ui/status-badge";
import { SidebarItem } from "./sidebar-item";
import { cn } from "@/lib/utils";
import { signOut } from "@/features/auth/actions";

export function AppShell({
  children,
  configured,
}: {
  children: React.ReactNode;
  configured: boolean;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [query, setQuery] = useState("");
  const sidebar = useRef<HTMLElement>(null);
  const isActive = (slug: string) =>
    pathname === `/${slug}` || pathname.startsWith(`/${slug}/`);
  const current = modules.find((m) => isActive(m.slug));
  const results = query.trim()
    ? modules.filter((m) =>
        m.name
          .toLocaleLowerCase("pt-BR")
          .includes(query.trim().toLocaleLowerCase("pt-BR")),
      )
    : [];
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusable = () =>
      Array.from(
        sidebar.current?.querySelectorAll<HTMLElement>(
          "a[href],button:not([disabled]),input:not([disabled])",
        ) ?? [],
      ).filter((el) => el.offsetParent !== null);
    focusable()[0]?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
      if (event.key !== "Tab") return;
      const elements = focusable();
      const first = elements[0];
      const last = elements.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    const resize = () => {
      if (window.innerWidth > 767) setOpen(false);
    };
    document.addEventListener("keydown", handleKey);
    window.addEventListener("resize", resize);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", handleKey);
      window.removeEventListener("resize", resize);
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, [open]);
  return (
    <div className={cn("app-shell", collapsed && "sidebar-collapsed")}>
      <a href="#conteudo" className="skip-link">
        Pular para o conteúdo
      </a>
      {open && (
        <button
          className="sidebar-overlay"
          aria-label="Fechar navegação"
          onClick={() => setOpen(false)}
        />
      )}
      <aside
        ref={sidebar}
        id="navegacao"
        className={cn("sidebar", open && "is-open")}
        aria-label="Menu principal"
        role={open ? "dialog" : undefined}
        aria-modal={open ? true : undefined}
      >
        <div className="sidebar-brand-row">
          <Link
            href="/dashboard"
            onClick={() => setOpen(false)}
            className="brand"
            aria-label="K. Up Biz — dashboard"
          >
            <span className="brand-mark">
              K<span>.</span>
            </span>
            <span className="brand-copy">
              K. Up Biz<small>AGENCY WORKSPACE</small>
            </span>
          </Link>
          <GlassButton
            variant="ghost"
            size="icon"
            className="collapse-toggle"
            aria-label={
              collapsed ? "Expandir menu lateral" : "Recolher menu lateral"
            }
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
          >
            {collapsed ? (
              <PanelLeftOpen size={16} />
            ) : (
              <PanelLeftClose size={16} />
            )}
          </GlassButton>
          <GlassButton
            variant="ghost"
            size="icon"
            className="sidebar-mobile-close"
            aria-label="Fechar menu"
            onClick={() => setOpen(false)}
          >
            <X size={18} />
          </GlassButton>
        </div>
        <div className="workspace-label">
          <span className="workspace-icon">
            <Command size={17} />
          </span>
          <span className="workspace-copy">
            Minha agência<small>Workspace principal</small>
          </span>
          <ChevronRight size={14} className="workspace-chevron" />
        </div>
        <nav aria-label="Módulos do CRM">
          {["Visão geral", "Comercial", "Operação", "Estratégia"].map(
            (group) => (
              <div className="nav-group" key={group}>
                <p>{group}</p>
                {modules
                  .filter((m) => m.group === group)
                  .map((m) => (
                    <SidebarItem
                      key={m.slug}
                      href={`/${m.slug}`}
                      label={m.name}
                      icon={m.icon}
                      active={isActive(m.slug)}
                      collapsed={collapsed}
                      badge={
                        m.slug === "inteligencia-artificial" ? "IA" : undefined
                      }
                      onNavigate={() => setOpen(false)}
                    />
                  ))}
              </div>
            ),
          )}
        </nav>
        <div className="sidebar-note">
          <span className="sidebar-note-symbol">↗</span>
          <p>
            Seu próximo nível
            <br />
            <strong>começa com clareza.</strong>
          </p>
          <Link href="/relatorios" aria-label="Conhecer relatórios">
            <ArrowUpRight size={16} />
          </Link>
        </div>
        <div className="sidebar-footer">
          <span className="status-dot" />
          <span className="sidebar-footer-copy">
            K. Up Biz CRM<small>Workspace · v0.1.0</small>
          </span>
        </div>
      </aside>
      <div className="main-area">
        <header className="topbar">
          <div className="topbar-location">
            <GlassButton
              variant="ghost"
              size="icon"
              className="mobile-toggle"
              aria-label={open ? "Fechar menu" : "Abrir menu"}
              aria-expanded={open}
              aria-controls="navegacao"
              onClick={() => setOpen(!open)}
            >
              {open ? <X size={20} /> : <Menu size={20} />}
            </GlassButton>
            <span className="breadcrumb">
              <span>Workspace</span>
              <ChevronRight size={13} />
              <strong>{current?.name ?? "CRM"}</strong>
            </span>
          </div>
          <div className="topbar-actions">
            <div className="module-search">
              <Search size={16} aria-hidden="true" />
              <GlassInput
                variant="quiet"
                type="search"
                aria-label="Buscar módulos"
                placeholder="Buscar no workspace…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setQuery("");
                }}
              />
              {query && (
                <nav
                  className="search-results"
                  aria-label="Resultados da busca"
                >
                  {results.length ? (
                    results.map((m) => (
                      <Link
                        key={m.slug}
                        href={`/${m.slug}`}
                        onClick={() => setQuery("")}
                      >
                        <m.icon size={16} />
                        {m.name}
                        <ArrowUpRight size={14} />
                      </Link>
                    ))
                  ) : (
                    <p>Nenhum módulo encontrado.</p>
                  )}
                </nav>
              )}
            </div>
            <StatusBadge
              tone={configured ? "success" : "blue"}
              className="environment"
            >
              <span className="status-dot" />
              {configured ? "Sessão ativa" : "Demonstração"}
            </StatusBadge>
            {configured ? (
              <form action={signOut}>
                <GlassButton
                  variant="ghost"
                  size="icon"
                  aria-label="Sair do workspace"
                  title="Sair do workspace"
                >
                  <LogOut size={18} />
                </GlassButton>
              </form>
            ) : (
              <span className="avatar">K</span>
            )}
          </div>
        </header>
        <main id="conteudo" tabIndex={-1}>
          {children}
        </main>
        <footer className="page-footer">
          <span>
            K. Up Biz <span className="footer-separator">/</span> Gestão que
            conecta. Resultados que crescem.
          </span>
          <span>
            <ShieldCheck size={13} /> Ambiente de desenvolvimento ·{" "}
            {new Date().getFullYear()}
          </span>
        </footer>
      </div>
    </div>
  );
}
