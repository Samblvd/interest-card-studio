import { useState } from 'react';
import { Sliders, User, X } from 'lucide-react';
import { THEME_PRESETS } from '../data/themes-and-assets';
import type { ClassroomThemeConfig, StudentIdentity, ThemeId } from '../types';

interface SettingsModalProps {
  open: boolean;
  student: StudentIdentity;
  classroomTheme: ClassroomThemeConfig;
  onClose: () => void;
  onSave: (next: { student: StudentIdentity; classroomTheme: ClassroomThemeConfig }) => void;
}

export function SettingsModal({
  open,
  student,
  classroomTheme,
  onClose,
  onSave,
}: SettingsModalProps) {
  const [name, setName] = useState(student.name);
  const [presetId, setPresetId] = useState<ThemeId>(classroomTheme.presetId);
  const [customThemeTitle, setCustomThemeTitle] = useState(classroomTheme.customThemeTitle);
  const [customThemeRule, setCustomThemeRule] = useState(classroomTheme.customThemeRule);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-slate-700" />
            <h3 className="text-base font-bold text-slate-900">课堂主题与身份设置</h3>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-5">
          <div>
            <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <User className="h-3.5 w-3.5" /> 展示昵称（用于排行榜与展厅署名）
            </label>
            <input
              value={name}
              maxLength={16}
              onChange={(e) => setName(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-slate-900"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700">
              课堂创作模式（默认完全开放，也可切换预设或自定义本节要求）
            </label>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {THEME_PRESETS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setPresetId(t.id)}
                  className={`rounded-xl border p-2.5 text-left transition ${
                    presetId === t.id
                      ? 'border-slate-900 bg-slate-900/5 ring-2 ring-slate-900/10'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="text-xs font-bold text-slate-900">{t.name.split(' · ')[0]}</div>
                  <div className="mt-0.5 text-[10px] text-slate-500">{t.tag}</div>
                </button>
              ))}
            </div>

            <div className="mt-2.5 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-semibold text-slate-600">
                老师自定义本节限定主题（选填，留空则完全开放）
              </div>
              <input
                value={customThemeTitle}
                maxLength={24}
                onChange={(e) => setCustomThemeTitle(e.target.value)}
                placeholder="例如：把你的期末报告做成互动兴趣卡"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-slate-900"
              />
              <textarea
                value={customThemeRule}
                rows={2}
                onChange={(e) => setCustomThemeRule(e.target.value)}
                placeholder="例如：结合左侧思路库里的期末报告要点，做成 3 分钟内能让同学边玩边懂的闯关卡"
                className="w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-slate-900"
              />
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-500">
            说明：AI 模型服务由服务端统一托管调用，学生无需配置任何密钥；全班展厅、排行榜和思路库数据自动通过后端共享存储。
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => {
              onSave({
                student: { ...student, name: name.trim() || '初二体验同学' },
                classroomTheme: {
                  presetId,
                  customThemeTitle: customThemeTitle.trim(),
                  customThemeRule: customThemeRule.trim(),
                },
              });
              onClose();
            }}
            className="rounded-xl bg-[#17181C] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            保存生效
          </button>
        </div>
      </div>
    </div>
  );
}
