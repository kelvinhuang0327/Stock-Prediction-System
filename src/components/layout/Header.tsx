"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Search, Bell, Menu, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/** Shared by the desktop navigation and the mobile menu. */
const NAV_LINKS = [
    { href: "/", label: "總覽" },
    { href: "/research/strategy-lab", label: "策略研究" },
    { href: "/watchlist", label: "自選股" },
    { href: "/rankings", label: "排行" },
    { href: "/institutional", label: "法人" },
    { href: "/signals", label: "訊號" },
    { href: "/backtest", label: "回測" },
    { href: "/screener", label: "篩選" },
    { href: "/sectors", label: "類股" },
    { href: "/asset-doubling", label: "資產翻倍" },
    { href: "/alerts/daily", label: "每日提醒" },
    { href: "/candidates", label: "候選股" },
    { href: "/report/daily", label: "每日報告" },
    { href: "/report/weekly", label: "每週回顧" },
    { href: "/analysis", label: "AI 分析" },
];

function MobileMenu() {
    const pathname = usePathname();
    const [isOpen, setIsOpen] = useState(false);
    const [shownPath, setShownPath] = useState(pathname);
    const rootRef = useRef<HTMLDivElement>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);

    // Also covers the browser's back and forward buttons.
    if (pathname !== shownPath) {
        setShownPath(pathname);
        setIsOpen(false);
    }

    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            setIsOpen(false);
            buttonRef.current?.focus();
        };
        // A tap, or Tab past the last link, outside the menu.
        const onLeave = (event: Event) => {
            if (!rootRef.current?.contains(event.target as Node)) setIsOpen(false);
        };
        document.addEventListener("keydown", onKeyDown);
        document.addEventListener("pointerdown", onLeave);
        document.addEventListener("focusin", onLeave);
        return () => {
            document.removeEventListener("keydown", onKeyDown);
            document.removeEventListener("pointerdown", onLeave);
            document.removeEventListener("focusin", onLeave);
        };
    }, [isOpen]);

    const handleLinkClick = () => {
        setIsOpen(false);
        // The clicked link disappears; keep keyboard focus in the header.
        buttonRef.current?.focus();
    };

    return (
        <div ref={rootRef} className="md:hidden">
            <button
                ref={buttonRef}
                className="inline-flex items-center justify-center rounded-md font-medium h-9 w-9 mr-2"
                type="button"
                aria-label={isOpen ? "關閉選單" : "開啟選單"}
                aria-expanded={isOpen}
                aria-controls="mobile-menu"
                onClick={() => setIsOpen(open => !open)}
            >
                {isOpen ? <X aria-hidden className="h-5 w-5" /> : <Menu aria-hidden className="h-5 w-5" />}
            </button>
            {isOpen && (
                // Colours come straight from the variables: Tailwind 4 does not load tailwind.config.js here,
                // so bg-background and similar classes produce no CSS and the page would show through.
                <nav
                    id="mobile-menu"
                    aria-label="主選單"
                    className="absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain border-b border-[hsl(var(--border))] bg-[hsl(var(--background))] shadow-lg"
                >
                    <ul className="grid grid-cols-2 gap-1 p-4">
                        {NAV_LINKS.map(({ href, label }) => (
                            <li key={href}>
                                <Link
                                    href={href}
                                    aria-current={href === pathname ? "page" : undefined}
                                    onClick={handleLinkClick}
                                    className={`block rounded-md px-3 py-3 text-sm font-medium hover:bg-[hsl(var(--muted))] ${href === pathname ? "bg-[hsl(var(--muted))] text-[hsl(var(--primary))]" : ""}`}
                                >
                                    {label}
                                </Link>
                            </li>
                        ))}
                    </ul>
                </nav>
            )}
        </div>
    );
}

export function Header() {
    return (
        <header className="sticky top-0 z-50 w-full border-b border-border/50 bg-background/80 backdrop-blur-xl supports-[backdrop-filter]:bg-background/70 shadow-lg">
            <div className="container flex h-16 items-center px-4 md:px-6">
                <div className="mr-4 hidden md:flex">
                    <Link href="/" className="mr-6 flex items-center space-x-2">
                        <span className="hidden font-bold sm:inline-block">
                            Stock洞察平台
                        </span>
                    </Link>
                    <nav className="flex items-center space-x-6 text-sm font-medium">
                        {NAV_LINKS.map(({ href, label }) => (
                            <Link
                                key={href}
                                href={href}
                                className={href === "/asset-doubling"
                                    ? "px-3 py-1.5 rounded-lg bg-primary/10 text-primary border border-primary/30 hover:bg-primary/20 transition-all hover:scale-105 hover:shadow-lg hover:shadow-primary/20"
                                    : `transition-colors hover:text-foreground/80 ${href === "/" ? "text-foreground" : "text-foreground/60"}`}
                            >
                                {label}
                            </Link>
                        ))}
                    </nav>
                </div>
                <MobileMenu />
                <div className="flex flex-1 items-center justify-between space-x-2 md:justify-end">
                    <div className="w-full flex-1 md:w-auto md:flex-none">
                        <div className="relative">
                            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                            <input
                                type="search"
                                placeholder="搜尋股票..."
                                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 pl-8 md:w-[200px] lg:w-[300px]"
                            />
                        </div>
                    </div>
                    <nav className="flex items-center space-x-2">
                        <button className="inline-flex items-center justify-center rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 hover:bg-accent hover:text-accent-foreground h-9 w-9">
                            <Bell className="h-4 w-4" />
                            <span className="sr-only">Notifications</span>
                        </button>
                    </nav>
                </div>
            </div>
        </header>
    );
}
