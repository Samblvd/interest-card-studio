import { useMemo, useState } from 'react';
import { Copy, Download, Heart, Monitor, Play, Search, Smartphone, X } from 'lucide-react';
import { THEME_BY_ID, THEME_PRESETS } from '../data/themes-and-assets';
import { buildStandaloneHtmlFile } from '../lib/card-sdk';
import type { AssetItem, GalleryCard, ThemeId } from '../types';
import { CardPreviewFrame } from './CardPreviewFrame';

interface GalleryViewProps {
  cards: GalleryCard[];
  playerName: string;
  customAssets: AssetItem[];
  onToggleLike: (cardId: string) => void;
  onRecordPlay: (cardId: string) => void;
  onRemixCard: (card: GalleryCard) => void;
}

export function GalleryView({
  cards,
  playerName,
  customAssets,
  onToggleLike,
  onRecordPlay,
  onRemixCard,
}: GalleryViewProps) {
  const [query, setQuery] = useState('');
  const [filterTheme, setFilterTheme] = useState<ThemeId | 'all'>('all');
  const [activeCard, setActiveCard] = useState<GalleryCard | null>(null);
  const [deviceMode, setDeviceMode] = useState<'phone' | 'desktop'>('phone');
  const [reloadNonce, setReloadNonce] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cards
      .filter((c) => (filterTheme === 'all' ? true : c.themeId === filterTheme))
      .filter(
        (c) =>
          !q ||
          c.title.toLowerCase().includes(q) ||
          c.description.toLowerCase().includes(q) ||
          c.authorName.toLowerCase().includes(q),
      )
      .sort((a, b) => b.likes - a.likes || b.publishedAt - a.publishedAt);
  }, [cards, query, filterTheme]);

  function openCard(card: GalleryCard) {
    setActiveCard(card);
    setReloadNonce((n) => n + 1);
    onRecordPlay(card.id);
  }

  function downloadCard(card: GalleryCard) {
    const standalone = buildStandaloneHtmlFile(card.html, card.id, customAssets);
    const blob = new Blob([standalone], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${card.title.replace(/[\\/:*?"<>|]/g, '_')}.html`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mx-auto flex h-[calc(100vh-56px)] max-w-6xl flex-col px-6 py-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">全班兴趣卡展厅</h2>
          <p className="mt-1 text-xs text-slate-500">
            点开任意同学的作品直接试玩、刷排行榜、点赞，或者点击「做个同款」改出你自己的版本！
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜作品或作者…"
              className="w-48 rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs outline-none focus:border-slate-900"
            />
          </div>

          <div className="flex rounded-xl border border-slate-200 bg-white p-1 text-xs">
            <button
              onClick={() => setFilterTheme('all')}
              className={`rounded-lg px-2.5 py-1 font-medium transition ${
                filterTheme === 'all' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              全部
            </button>
            {THEME_PRESETS.map((t) => (
              <button
                key={t.id}
                onClick={() => setFilterTheme(t.id)}
                className={`rounded-lg px-2.5 py-1 font-medium transition ${
                  filterTheme === t.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {t.name.split(' · ')[0]}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-6 grid flex-1 grid-cols-1 gap-4 overflow-y-auto pb-8 sm:grid-cols-2 lg:grid-cols-3">
        {filtered.map((card) => {
          const theme = THEME_BY_ID[card.themeId];
          return (
            <div
              key={card.id}
              className="group flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-2xl">
                    {card.icon}
                  </div>
                  <span
                    className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
                    style={{ background: theme.softBg, color: theme.accent }}
                  >
                    {theme.name.split(' · ')[0]}
                  </span>
                </div>

                <h3 className="mt-3.5 text-base font-bold text-slate-900">{card.title}</h3>
                <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-500">{card.description}</p>
              </div>

              <div className="mt-5">
                <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-[11px] text-slate-400">
                  <span>作者：{card.authorName}</span>
                  <span>试玩 {card.plays} 次</span>
                </div>

                <div className="mt-3 flex items-center gap-2">
                  <button
                    onClick={() => openCard(card)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#17181C] px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    立刻试玩
                  </button>
                  <button
                    onClick={() => onToggleLike(card.id)}
                    className={`inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      card.likedByMe
                        ? 'border-rose-200 bg-rose-50 text-rose-600'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Heart className={`h-3.5 w-3.5 ${card.likedByMe ? 'fill-current' : ''}`} />
                    {card.likes}
                  </button>
                  <button
                    title="做个同款"
                    onClick={() => onRemixCard(card)}
                    className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {activeCard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
          <div className="flex h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-[#F4F5F8] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3">
              <div className="flex items-center gap-2.5">
                <span className="text-xl">{activeCard.icon}</span>
                <div>
                  <div className="text-sm font-bold text-slate-900">{activeCard.title}</div>
                  <div className="text-[11px] text-slate-400">作者：{activeCard.authorName}</div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
                  <button
                    onClick={() => setDeviceMode('phone')}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                      deviceMode === 'phone' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    <Smartphone className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => setDeviceMode('desktop')}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                      deviceMode === 'desktop' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    <Monitor className="h-3.5 w-3.5" />
                  </button>
                </div>
                <button
                  onClick={() => downloadCard(activeCard)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" /> 下载本地网页
                </button>
                <button
                  onClick={() => {
                    const target = activeCard;
                    setActiveCard(null);
                    onRemixCard(target);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Copy className="h-3.5 w-3.5" /> 做个同款
                </button>
                <button
                  onClick={() => setActiveCard(null)}
                  className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="bg-dot-grid flex-1 overflow-y-auto p-6">
              <CardPreviewFrame
                html={activeCard.html}
                cardId={activeCard.id}
                playerName={playerName}
                deviceMode={deviceMode}
                reloadNonce={reloadNonce}
                customAssets={customAssets}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
