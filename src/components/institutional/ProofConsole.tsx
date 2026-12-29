'use client';

import React, { useState } from 'react';
import {
  ArrowRight,
  Building2,
  Check,
  Crop,
  FileText,
  Keyboard,
  LayoutGrid,
  MessageSquare,
  Sparkles,
  Trophy,
  Upload,
} from 'lucide-react';
import { InlineMath } from 'react-katex';
import { NtaStatusBadge } from '@/components/QuestionPalette';
import { QuestionStatus } from '@/lib/types';

type ProofTab = 'pipeline' | 'nta' | 'ranks';

const COLLEGE_PRESETS = ['Sri Vidya Junior College', 'Apex JEE Academy', 'Vignan Junior College'];

const PREVIEW_PALETTE: { n: number; initial: QuestionStatus }[] = [
  { n: 1, initial: 'answered' },
  { n: 2, initial: 'answered' },
  { n: 3, initial: 'unanswered' },
  { n: 4, initial: 'review' },
  { n: 5, initial: 'answered_and_review' },
  { n: 6, initial: 'not_visited' },
];

const CYCLE_ORDER: QuestionStatus[] = [
  'answered',
  'unanswered',
  'review',
  'answered_and_review',
  'not_visited',
];

const SAMPLE_RANKERS = [
  { rank: 1, name: 'K. Aarav Reddy', roll: '26MPC014', phy: 88, che: 84, mat: 92, total: 264, acc: '91.7%' },
  { rank: 2, name: 'S. Ananya Rao', roll: '26MPC007', phy: 82, che: 86, mat: 84, total: 252, acc: '88.9%' },
  { rank: 3, name: 'M. Rohith Verma', roll: '26MPC029', phy: 78, che: 80, mat: 88, total: 246, acc: '86.4%' },
  { rank: 4, name: 'P. Divya Sri', roll: '26MPC011', phy: 74, che: 82, mat: 79, total: 235, acc: '84.1%' },
];

/** Clean inline SVG Organic Chemistry reaction diagram for executive proof preview */
function OrganicReactionDiagram() {
  return (
    <svg
      viewBox="0 0 380 86"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="w-full max-w-[360px] h-auto mx-auto"
      role="img"
      aria-label="Conversion of ethanol to ethanal using copper catalyst at 573 Kelvin"
    >
      {/* Ethanol skeletal structure: CH3 - CH2 - OH */}
      <text x="10" y="57" fill="#0F1D3A" fontSize="13" fontWeight="600" fontFamily="ui-sans-serif, system-ui, sans-serif">
        CH
      </text>
      <text x="29" y="61" fill="#0F1D3A" fontSize="9.5" fontWeight="600" fontFamily="ui-sans-serif, system-ui, sans-serif">
        3
      </text>
      <line x1="39" y1="52" x2="62" y2="38" stroke="#0F1D3A" strokeWidth="1.8" strokeLinecap="round" />
      <line x1="62" y1="38" x2="88" y2="52" stroke="#0F1D3A" strokeWidth="1.8" strokeLinecap="round" />
      <text x="93" y="57" fill="#0F1D3A" fontSize="13" fontWeight="600" fontFamily="ui-sans-serif, system-ui, sans-serif">
        OH
      </text>
      <text x="48" y="75" fill="#525B70" fontSize="10" fontFamily="ui-sans-serif, system-ui, sans-serif">
        Ethanol
      </text>

      {/* Reaction arrow + reagent condition */}
      <text x="155" y="34" fill="#0F1D3A" fontSize="11.5" fontWeight="600" fontFamily="ui-sans-serif, system-ui, sans-serif">
        Cu / 573 K
      </text>
      <line x1="133" y1="47" x2="232" y2="47" stroke="#0F1D3A" strokeWidth="1.8" strokeLinecap="round" />
      <polyline points="224,42 234,47 224,52" fill="none" stroke="#0F1D3A" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <text x="163" y="64" fill="#525B70" fontSize="10" fontFamily="ui-sans-serif, system-ui, sans-serif">
        − H₂
      </text>

      {/* Ethanal skeletal structure: CH3 - CH=O */}
      <text x="252" y="57" fill="#0F1D3A" fontSize="13" fontWeight="600" fontFamily="ui-sans-serif, system-ui, sans-serif">
        CH
      </text>
      <text x="271" y="61" fill="#0F1D3A" fontSize="9.5" fontWeight="600" fontFamily="ui-sans-serif, system-ui, sans-serif">
        3
      </text>
      <line x1="281" y1="52" x2="305" y2="39" stroke="#0F1D3A" strokeWidth="1.8" strokeLinecap="round" />
      <line x1="305" y1="39" x2="331" y2="52" stroke="#0F1D3A" strokeWidth="1.8" strokeLinecap="round" />
      {/* Double bond to oxygen */}
      <line x1="302.5" y1="39" x2="302.5" y2="21" stroke="#0F1D3A" strokeWidth="1.7" strokeLinecap="round" />
      <line x1="307.5" y1="39" x2="307.5" y2="21" stroke="#0F1D3A" strokeWidth="1.7" strokeLinecap="round" />
      <text x="299" y="16" fill="#0F1D3A" fontSize="13" fontWeight="600" fontFamily="ui-sans-serif, system-ui, sans-serif">
        O
      </text>
      <text x="336" y="57" fill="#0F1D3A" fontSize="13" fontWeight="600" fontFamily="ui-sans-serif, system-ui, sans-serif">
        H
      </text>
      <text x="278" y="75" fill="#B58A38" fontSize="10" fontWeight="600" fontFamily="ui-sans-serif, system-ui, sans-serif">
        Product (P)
      </text>
    </svg>
  );
}

interface ProofConsoleProps {
  instituteName: string;
  onInstituteNameChange: (name: string) => void;
  onLaunchDemo: () => void;
  onOpenUpload: () => void;
}

export function ProofConsole({
  instituteName,
  onInstituteNameChange,
  onLaunchDemo,
  onOpenUpload,
}: ProofConsoleProps) {
  const [activeTab, setActiveTab] = useState<ProofTab>('pipeline');
  const [paletteStates, setPaletteStates] = useState<Record<number, QuestionStatus>>(() => {
    const init: Record<number, QuestionStatus> = {};
    PREVIEW_PALETTE.forEach((p) => (init[p.n] = p.initial));
    return init;
  });

  const displayInstitute = instituteName.trim() || 'Your Junior College';

  const cycleStatus = (num: number) => {
    setPaletteStates((prev) => {
      const cur = prev[num] ?? 'not_visited';
      const next = CYCLE_ORDER[(CYCLE_ORDER.indexOf(cur) + 1) % CYCLE_ORDER.length];
      return { ...prev, [num]: next };
    });
  };

  return (
    <div id="proof-console" className="scroll-mt-24">
      <div className="inst-card rounded-2xl overflow-hidden">
        {/* Console Top Deep Navy Bar */}
        <div className="bg-[#0F1D3A] text-white px-4 md:px-6 py-3 flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#C89D46]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-md bg-white/10 border border-[#C89D46]/55 flex items-center justify-center font-display font-bold text-[#E6C77A] text-sm shrink-0">
              {displayInstitute.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="font-display text-base md:text-lg font-medium leading-tight truncate text-white">
                {displayInstitute}
              </p>
              <p className="font-mono text-[10px] tracking-[0.14em] uppercase text-[#C89D46]">
                Official Computer-Based Test Portal
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#C89D46]/15 border border-[#C89D46]/50 font-mono text-[10px] font-semibold tracking-[0.12em] uppercase text-[#F1D899] whitespace-nowrap">
            <span className="w-1.5 h-1.5 rounded-full bg-[#C89D46]" />
            Live Institutional Preview
          </span>
        </div>

        {/* Unified Live White-Label Institute Toolbar (Right Inside the Console!) */}
        <div className="bg-white border-b border-[#E5DFD3] px-4 md:px-6 py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-1 min-w-0 bg-[#FAF8F4] border border-[#E5DFD3] focus-within:border-[#0F1D3A] focus-within:ring-2 focus-within:ring-[#C89D46]/25 rounded-lg px-3 py-1.5 transition-all">
            <Building2 className="w-4 h-4 text-[#B58A38] shrink-0" />
            <input
              type="text"
              value={instituteName}
              onChange={(e) => onInstituteNameChange(e.target.value)}
              placeholder="Type your institute or college name to preview live..."
              aria-label="Institute or college name for live preview"
              className="w-full bg-transparent text-xs md:text-sm font-medium text-[#0F1D3A] placeholder-[#525B70]/60 focus:outline-none min-w-0"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px] shrink-0">
            <span className="text-[#525B70] mr-0.5 hidden sm:inline">Preview as:</span>
            {COLLEGE_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => onInstituteNameChange(preset)}
                className={`px-2.5 py-1 rounded-full border transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89D46] ${
                  instituteName === preset
                    ? 'bg-[#0F1D3A] text-white border-[#0F1D3A]'
                    : 'bg-[#FAF8F4] text-[#525B70] border-[#E5DFD3] hover:border-[#0F1D3A] hover:text-[#0F1D3A]'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        {/* 3-Tab Segmented Switcher */}
        <div className="bg-[#F3EFE6] border-b border-[#E5DFD3] px-3 md:px-6 py-2 flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'pipeline', label: '1. PDF to Exam Pipeline', icon: FileText },
              { id: 'nta', label: '2. Branded NTA Exam Screen', icon: LayoutGrid },
              { id: 'ranks', label: '3. WhatsApp Rank Sheet & AI Diagnosis', icon: Trophy },
            ] as const
          ).map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-3.5 md:px-4 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89D46] ${
                  isActive
                    ? 'bg-white text-[#0F1D3A] border border-[#E5DFD3] shadow-xs ring-1 ring-[#C89D46]/35'
                    : 'text-[#525B70] hover:text-[#0F1D3A] hover:bg-white/60 border border-transparent'
                }`}
              >
                <tab.icon className={`w-3.5 h-3.5 ${isActive ? 'text-[#B58A38]' : 'text-[#525B70]'}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        <div className="p-5 md:p-6 bg-[#FAF8F4]/65">
          {/* ── TAB 1: PDF to Exam Pipeline (Zero Dev Jargon, Crisp Inline SVG Proof) ── */}
          {activeTab === 'pipeline' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
                {/* Left: Uploaded PDF Paper */}
                <div className="bg-white rounded-xl border border-[#E5DFD3] overflow-hidden flex flex-col h-full">
                  <div className="px-4 py-2.5 bg-[#F3EFE6] border-b border-[#E5DFD3] flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#525B70]">
                      Uploaded PDF Paper
                    </span>
                    <span className="font-mono text-[10px] text-[#525B70] truncate">
                      Sunday_Mock_Test.pdf
                    </span>
                  </div>

                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    {/* Chemistry Question with Dashed Gold Auto-Crop Frame */}
                    <div className="p-4 rounded-lg bg-[#FAF8F4] border border-[#E5DFD3] space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] font-bold uppercase tracking-[0.1em] text-[#B58A38]">
                          Chemistry • Section A
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FBF6EA] border border-[#C89D46]/50 text-[10px] font-semibold text-[#8F6B24] whitespace-nowrap">
                          <Crop className="w-3 h-3" /> Auto-Cropped Diagram
                        </span>
                      </div>
                      <p className="text-xs text-[#0F1D3A] leading-relaxed">
                        41. Identify the major product (P) formed when ethanol is heated over
                        copper at 573 K:
                      </p>
                      <div className="p-3 rounded-lg bg-white border-2 border-dashed border-[#C89D46]/70">
                        <OrganicReactionDiagram />
                      </div>
                    </div>

                    {/* Section B Numerical Stem */}
                    <div className="p-4 rounded-lg bg-[#FAF8F4] border border-[#E5DFD3] space-y-1.5">
                      <span className="font-mono text-[10px] font-bold uppercase tracking-[0.1em] text-[#525B70]">
                        Mathematics • Section B (Numerical)
                      </span>
                      <p className="text-xs text-[#0F1D3A] leading-relaxed">
                        68. Evaluate the definite integral{' '}
                        <InlineMath math="\displaystyle \int_0^3 2x^2\,dx" />.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Right: Ready-to-Publish NTA Exam */}
                <div className="bg-white rounded-xl border border-[#E5DFD3] overflow-hidden flex flex-col h-full">
                  <div className="px-4 py-2.5 bg-[#0F1D3A] text-white flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#F1D899]">
                      Ready-to-Publish NTA Exam
                    </span>
                    <span className="font-mono text-[10px] text-white/75 whitespace-nowrap">
                      Verified Format
                    </span>
                  </div>

                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    {/* Q41 Parsed MCQ */}
                    <div className="p-4 rounded-lg border border-slate-200 bg-white space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#0F1D3A]">
                          Q41 · Organic Chemistry
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-[10px] font-bold text-slate-700">
                            MCQ
                          </span>
                          <span className="px-2 py-0.5 rounded bg-emerald-50 text-[10px] font-bold text-[#15803D]">
                            +4
                          </span>
                          <span className="px-2 py-0.5 rounded bg-rose-50 text-[10px] font-bold text-[#BE123C]">
                            −1
                          </span>
                        </div>
                      </div>
                      <div className="p-2.5 rounded border border-slate-200 bg-white">
                        <OrganicReactionDiagram />
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-800">
                        {[
                          { id: 'A', label: 'Ethanal' },
                          { id: 'B', label: 'Ethanoic acid' },
                          { id: 'C', label: 'Ethene' },
                          { id: 'D', label: 'Diethyl ether' },
                        ].map((opt) => (
                          <div
                            key={opt.id}
                            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-200 bg-[#FAF8F4]/70"
                          >
                            <span className="font-bold text-[#0F1D3A]">({opt.id})</span>
                            <span className="truncate">{opt.label}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Q68 Parsed Numerical (NO Answer Leaked!) */}
                    <div className="p-4 rounded-lg border border-slate-200 bg-white space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#0F1D3A]">
                          Q68 · Definite Integration
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-[#FBF6EA] border border-[#C89D46]/45 text-[10px] font-bold text-[#8F6B24]">
                            NUMERICAL
                          </span>
                          <span className="px-2 py-0.5 rounded bg-emerald-50 text-[10px] font-bold text-[#15803D]">
                            +4 / 0
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="text-xs text-slate-900">
                          <InlineMath math="\displaystyle \int_0^3 2x^2\,dx" />
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="px-3 py-1.5 rounded border border-slate-300 bg-[#f8fafc] text-[11px] font-mono text-slate-400">
                            Enter Numerical Value
                          </div>
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#F3EFE6] border border-[#E5DFD3] text-[10px] font-semibold text-[#0F1D3A] whitespace-nowrap">
                            <Keyboard className="w-3 h-3 text-[#B58A38]" /> Keypad Enabled
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-xs text-[#525B70]">
                  Faculty review every question, paste answer keys in bulk, and publish one clean
                  exam link for the entire batch.
                </p>
                <button
                  type="button"
                  onClick={onOpenUpload}
                  className="inst-navy-btn px-5 py-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89D46]"
                >
                  <Upload className="w-3.5 h-3.5 text-[#E6C77A]" />
                  Teacher Portal Login
                </button>
              </div>
            </div>
          )}

          {/* ── TAB 2: Branded NTA Exam Screen ── */}
          {activeTab === 'nta' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-300 overflow-hidden bg-white shadow-sm">
                <div className="bg-[#1e293b] text-white px-4 py-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate">
                      JEE Main Full Syllabus Mock — Sunday Test
                    </p>
                    <p className="text-[10px] text-slate-300 truncate">{displayInstitute}</p>
                  </div>
                  <span className="font-mono text-[11px] font-bold bg-[#0284c7] px-2.5 py-0.5 rounded-full tabular-nums">
                    02:48:15
                  </span>
                </div>

                <div className="bg-[#f8fafc] border-b border-slate-300 px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-700">
                  <span>
                    Candidate: <strong className="text-slate-900">K. Aarav Reddy</strong> · Roll:{' '}
                    <strong className="font-mono text-slate-900">26MPC014</strong>
                  </span>
                  <span className="font-semibold text-[#1d4ed8]">Chemistry · Section A</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12">
                  <div className="md:col-span-8 p-4 md:p-5 border-b md:border-b-0 md:border-r border-slate-300 space-y-3">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-200 text-xs">
                      <strong className="text-slate-900">Question No. 14</strong>
                      <span className="text-slate-600">
                        Marks: <strong className="text-green-700">+4</strong>,{' '}
                        <strong className="text-red-700">−1</strong>
                      </span>
                    </div>
                    <p className="text-xs md:text-sm text-slate-900 leading-relaxed">
                      Identify the product formed when propanone reacts with{' '}
                      <InlineMath math="\text{CH}_3\text{MgBr}" /> followed by acid hydrolysis{' '}
                      <InlineMath math="(\text{H}_3\text{O}^+)" />:
                    </p>
                    <div className="space-y-1.5 text-xs text-slate-800">
                      {[
                        { id: 'A', label: '2-methylpropan-2-ol', active: true },
                        { id: 'B', label: 'butan-2-ol', active: false },
                        { id: 'C', label: 'propan-2-ol', active: false },
                        { id: 'D', label: '2-methylpropan-1-ol', active: false },
                      ].map((opt) => (
                        <div
                          key={opt.id}
                          className={`flex items-center gap-2.5 px-3 py-1.5 rounded border ${
                            opt.active
                              ? 'bg-[#eff6ff] border-[#93c5fd] font-medium'
                              : 'border-slate-200'
                          }`}
                        >
                          <span
                            className={`w-3.5 h-3.5 rounded-full border shrink-0 ${
                              opt.active ? 'border-[#2563eb] border-[4px]' : 'border-slate-400'
                            }`}
                          />
                          <span className="font-bold">({opt.id})</span>
                          <span>{opt.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="md:col-span-4 p-4 bg-[#f8fafc] space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-800">Question Palette</span>
                      <span className="text-[10px] text-[#525B70]">Click to cycle</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 place-items-center bg-white border border-slate-200 rounded-lg p-3">
                      {PREVIEW_PALETTE.map((item) => (
                        <button
                          key={item.n}
                          type="button"
                          onClick={() => cycleStatus(item.n)}
                          className="cursor-pointer transition-transform hover:scale-105"
                          title="Click to cycle NTA status"
                        >
                          <NtaStatusBadge status={paletteStates[item.n]} count={item.n} size="md" />
                        </button>
                      ))}
                    </div>
                    <p className="text-[10.5px] text-slate-600 leading-snug">
                      Authentic beveled status indicators build calm exam-hall familiarity before
                      the real test day.
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-xs text-[#525B70]">
                  Launches full-screen with{' '}
                  <strong className="text-[#0F1D3A]">{displayInstitute}</strong> branded directly in
                  the official exam header.
                </p>
                <button
                  type="button"
                  onClick={onLaunchDemo}
                  className="inst-navy-btn px-5 py-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89D46]"
                >
                  Open Full-Screen NTA Simulation
                  <ArrowRight className="w-3.5 h-3.5 text-[#E6C77A]" />
                </button>
              </div>
            </div>
          )}

          {/* ── TAB 3: Parent WhatsApp Rank Sheet & AI Diagnosis ── */}
          {activeTab === 'ranks' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              <div className="lg:col-span-7 bg-white rounded-xl border border-[#E5DFD3] overflow-hidden flex flex-col">
                <div className="px-5 py-3.5 bg-[#0F1D3A] text-white border-b-2 border-[#C89D46] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-display text-base font-medium leading-tight">
                      {displayInstitute}
                    </p>
                    <p className="font-mono text-[10px] text-[#E6C77A] tracking-[0.12em] uppercase">
                      Official A4 Merit List · Batch MPC-A
                    </p>
                  </div>
                  <span className="font-mono text-[10px] bg-white/10 px-2 py-0.5 rounded">
                    Max: 300
                  </span>
                </div>
                <div className="overflow-x-auto flex-1">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-[#F3EFE6] border-b border-[#E5DFD3] font-mono text-[10px] uppercase tracking-[0.08em] text-[#525B70]">
                        <th className="text-left px-3 py-2.5">Rank</th>
                        <th className="text-left px-3 py-2.5">Candidate</th>
                        <th className="text-right px-2 py-2.5">P</th>
                        <th className="text-right px-2 py-2.5">C</th>
                        <th className="text-right px-2 py-2.5">M</th>
                        <th className="text-right px-3 py-2.5">Score</th>
                        <th className="text-right px-3 py-2.5">Acc.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5DFD3]">
                      {SAMPLE_RANKERS.map((r) => (
                        <tr key={r.rank} className={r.rank === 1 ? 'bg-[#FBF6EA]/70' : 'bg-white'}>
                          <td className="px-3 py-2.5 font-mono font-bold text-[#0F1D3A]">
                            #{r.rank}
                          </td>
                          <td className="px-3 py-2.5">
                            <p className="font-semibold text-[#0F1D3A]">{r.name}</p>
                            <p className="font-mono text-[10px] text-[#525B70]">{r.roll}</p>
                          </td>
                          <td className="text-right px-2 py-2.5 font-mono tabular-nums text-slate-600">
                            {r.phy}
                          </td>
                          <td className="text-right px-2 py-2.5 font-mono tabular-nums text-slate-600">
                            {r.che}
                          </td>
                          <td className="text-right px-2 py-2.5 font-mono tabular-nums text-slate-600">
                            {r.mat}
                          </td>
                          <td className="text-right px-3 py-2.5 font-mono font-bold tabular-nums text-[#0F1D3A]">
                            {r.total}
                          </td>
                          <td className="text-right px-3 py-2.5 font-mono font-semibold tabular-nums text-[#15803D]">
                            {r.acc}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="lg:col-span-5 flex flex-col justify-between gap-4">
                <div className="bg-white rounded-xl border border-[#E5DFD3] border-l-4 border-l-[#C89D46] p-4 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#B58A38]" />
                    <h4 className="font-semibold text-xs text-[#0F1D3A]">
                      Student AI Weak-Topic Diagnosis
                    </h4>
                  </div>
                  <ul className="space-y-1.5 text-[11.5px] text-[#334155]">
                    {[
                      'Strongest: Definite Integration (92%) & Coordination Comp. (88%)',
                      'Weakest: Rotational Motion (41%) & Electrostatics (48%)',
                      'Negative Impact: −11 marks lost on rushed Section A guesses',
                      'Time Strategy: Avg 1m 42s/Q; spend 15m less on lengthy Math',
                      '3-Day Action Plan: Revise 25 PYQs on Torque & Gauss Law',
                    ].map((item, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-[#15803D] shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="bg-[#ECFDF5] rounded-xl border border-emerald-200 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-[#15803D]">
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span className="font-mono text-[10px] font-bold uppercase tracking-[0.12em]">
                      1-Click Parent WhatsApp Summary
                    </span>
                  </div>
                  <pre className="font-mono text-[10.5px] text-[#0F1D3A] whitespace-pre-wrap leading-relaxed">
                    {`*${displayInstitute}*
Sunday Mock Result — Batch MPC-A
#1 K. Aarav Reddy — 264/300 (91.7%)
#2 S. Ananya Rao — 252/300 (88.9%)
#3 M. Rohith Verma — 246/300 (86.4%)`}
                  </pre>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
