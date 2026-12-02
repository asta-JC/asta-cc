import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Compass, Cpu, ExternalLink, Github, Mail, Moon, Rocket, Send, Sparkles, Sun, Terminal, X } from 'lucide-react';
import { safeUrl, useContent } from '../cms/content';
import { ARENA_RADIUS } from './worldLayout';
import type { ControlInput, CraftState, WorldZone } from './types';

interface CyberHUDProps {
  zones: WorldZone[];
  activeZoneId: string | null;
  selectedZone: WorldZone | null;
  onSelectZone: (zone: WorldZone | null) => void;
  onTeleport: (zone: WorldZone) => void;
  inputRef: React.MutableRefObject<ControlInput>;
  craftRef: React.MutableRefObject<CraftState>;
  isMobile: boolean;
  theme: 'dark' | 'light';
  onToggleTheme: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onSwitchClassic: () => void;
}

export function CyberHUD({
  zones,
  activeZoneId,
  selectedZone,
  onSelectZone,
  onTeleport,
  inputRef,
  craftRef,
  isMobile,
  theme,
  onToggleTheme,
  onSwitchClassic,
}: CyberHUDProps) {
  const { settings, posts } = useContent();
  const [showControlsHint, setShowControlsHint] = useState(true);
  const [boosting, setBoosting] = useState(false);
  const [joyKnob, setJoyKnob] = useState({ x: 0, y: 0 });
  const radarRef = useRef<HTMLCanvasElement>(null);
  const keysRef = useRef(new Set<string>());
  const joyOriginRef = useRef<{ id: number; cx: number; cy: number } | null>(null);

  const activeZone = zones.find((z) => z.id === activeZoneId) || null;

  // Hide hint after a few seconds of driving
  useEffect(() => {
    const timer = window.setTimeout(() => setShowControlsHint(false), 7500);
    return () => window.clearTimeout(timer);
  }, []);

  // Keyboard driving + shortcuts
  useEffect(() => {
    const syncKeys = () => {
      const k = keysRef.current;
      let forward = 0;
      let turn = 0;
      if (k.has('KeyW') || k.has('ArrowUp')) forward += 1;
      if (k.has('KeyS') || k.has('ArrowDown')) forward -= 1;
      if (k.has('KeyA') || k.has('ArrowLeft')) turn -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) turn += 1;
      const boost = k.has('ShiftLeft') || k.has('ShiftRight');
      inputRef.current.forward = forward;
      inputRef.current.turn = turn;
      inputRef.current.boost = boost;
      setBoosting(boost);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.code === 'Escape' && selectedZone) {
        onSelectZone(null);
        return;
      }
      if ((e.code === 'KeyE' || e.code === 'Enter') && !selectedZone && activeZone) {
        onSelectZone(activeZone);
        return;
      }
      keysRef.current.add(e.code);
      syncKeys();
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        setShowControlsHint(false);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
      syncKeys();
    };

    const onBlur = () => {
      keysRef.current.clear();
      syncKeys();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [activeZone, selectedZone, onSelectZone, inputRef]);

  // Lightweight 2D Mini-Radar loop
  useEffect(() => {
    let raf = 0;
    const size = 108;
    const draw = () => {
      const canvas = radarRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, size, size);
          const half = size / 2;
          const scale = (half - 10) / ARENA_RADIUS;

          // Radar rings
          ctx.strokeStyle = theme === 'dark' ? 'rgba(223,188,104,0.22)' : 'rgba(137,99,28,0.25)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(half, half, half - 6, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(half, half, (half - 6) * 0.5, 0, Math.PI * 2);
          ctx.stroke();

          // Zone dots
          for (const z of zones) {
            const zx = half + z.position[0] * scale;
            const zy = half + z.position[2] * scale;
            ctx.fillStyle = z.color;
            ctx.beginPath();
            ctx.arc(zx, zy, z.id === activeZoneId ? 4.2 : 2.8, 0, Math.PI * 2);
            ctx.fill();
          }

          // Craft triangle
          const craft = craftRef.current;
          const cx = half + craft.x * scale;
          const cy = half + craft.z * scale;
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(-craft.yaw + Math.PI);
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.moveTo(0, -5);
          ctx.lineTo(3.5, 4);
          ctx.lineTo(-3.5, 4);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [zones, activeZoneId, craftRef, theme]);

  // Virtual Joystick handlers for mobile/touch
  const maxJoy = 36;
  const updateJoy = (clientX: number, clientY: number) => {
    const origin = joyOriginRef.current;
    if (!origin) return;
    const dx = clientX - origin.cx;
    const dy = clientY - origin.cy;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, maxJoy);
    const angle = Math.atan2(dy, dx);
    const kx = Math.cos(angle) * clamped;
    const ky = Math.sin(angle) * clamped;
    setJoyKnob({ x: kx, y: ky });
    inputRef.current.turn = kx / maxJoy;
    inputRef.current.forward = -ky / maxJoy;
  };

  const resetJoy = () => {
    joyOriginRef.current = null;
    setJoyKnob({ x: 0, y: 0 });
    inputRef.current.turn = 0;
    inputRef.current.forward = 0;
  };

  return (
    <div className="cyber-hud" data-theme={theme}>
      {/* Top Cyber Bar */}
      <header className="cyber-topbar">
        <div className="cyber-brand-group">
          <button type="button" className="cyber-brand" onClick={() => onTeleport(zones[0])}>
            <span className="cyber-brand-dot" />
            {settings.brand}
          </button>
          <span className="cyber-badge">3D CYBER-ARENA</span>
        </div>

        <nav className="cyber-teleport-nav" aria-label="Quick teleport">
          {zones.map((z) => (
            <button
              key={z.id}
              type="button"
              className={`cyber-nav-pill${activeZoneId === z.id ? ' is-active' : ''}`}
              style={{ '--zone-color': z.color } as React.CSSProperties}
              onClick={() => onTeleport(z)}
            >
              {z.kind === 'plaza' ? 'Plaza' : z.kind === 'notes' ? 'Notes' : z.kind === 'comms' ? 'Comms' : z.title}
            </button>
          ))}
        </nav>

        <div className="cyber-actions">
          <a className="cyber-action-link" href="/blog/">Blog</a>
          <a className="cyber-action-link" href="/about/">About</a>
          <button type="button" className="cyber-mode-btn" onClick={onSwitchClassic} title="Switch to classic 2D portfolio">
            <Terminal size={14} />
            <span>Reader</span>
          </button>
          <button
            type="button"
            className="cyber-icon-btn"
            onClick={onToggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? <Moon size={16} /> : <Sun size={16} />}
          </button>
        </div>
      </header>

      {/* Mini Radar */}
      <div className="cyber-radar" aria-hidden="true">
        <canvas ref={radarRef} width={108} height={108} />
        <span className="cyber-radar-label">
          <Compass size={10} /> RADAR
        </span>
      </div>

      {/* Controls Hint */}
      {showControlsHint && !selectedZone && (
        <div className="cyber-hint" role="status">
          <Sparkles size={14} />
          {isMobile
            ? 'Use the thumbstick to pilot · Tap any glowing pad or pill to inspect'
            : 'Drive with WASD / Arrows · Shift to boost · Drag to peek · Press E or click a pad'}
        </div>
      )}

      {/* Proximity Action Prompt */}
      {activeZone && !selectedZone && (
        <div className="cyber-prompt">
          <div className="cyber-prompt-meta">
            <span className="cyber-prompt-eyebrow">{activeZone.subtitle}</span>
            <strong>{activeZone.title}</strong>
          </div>
          <button
            type="button"
            className="cyber-prompt-btn"
            style={{ '--zone-color': activeZone.color } as React.CSSProperties}
            onClick={() => onSelectZone(activeZone)}
          >
            <span>{isMobile ? 'OPEN TERMINAL' : '[E] OPEN TERMINAL'}</span>
            <ArrowUpRight size={16} />
          </button>
        </div>
      )}

      {/* Mobile Touch Controls */}
      {isMobile && !selectedZone && (
        <>
          <div
            className="cyber-joystick"
            aria-label="Drive joystick"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              const rect = e.currentTarget.getBoundingClientRect();
              joyOriginRef.current = {
                id: e.pointerId,
                cx: rect.left + rect.width / 2,
                cy: rect.top + rect.height / 2,
              };
              updateJoy(e.clientX, e.clientY);
              setShowControlsHint(false);
            }}
            onPointerMove={(e) => {
              if (joyOriginRef.current?.id === e.pointerId) {
                updateJoy(e.clientX, e.clientY);
              }
            }}
            onPointerUp={resetJoy}
            onPointerCancel={resetJoy}
          >
            <div
              className="cyber-joystick-knob"
              style={{ transform: `translate(${joyKnob.x}px, ${joyKnob.y}px)` }}
            />
          </div>

          <div className="cyber-touch-buttons">
            <button
              type="button"
              className={`cyber-boost-btn${boosting ? ' is-boosting' : ''}`}
              onPointerDown={() => {
                inputRef.current.boost = true;
                setBoosting(true);
              }}
              onPointerUp={() => {
                inputRef.current.boost = false;
                setBoosting(false);
              }}
              onPointerCancel={() => {
                inputRef.current.boost = false;
                setBoosting(false);
              }}
            >
              <Rocket size={18} />
              <span>BOOST</span>
            </button>
          </div>
        </>
      )}

      {/* Terminal Inspector Modal */}
      {selectedZone && (
        <div className="cyber-modal-backdrop" onClick={() => onSelectZone(null)}>
          <article
            className="cyber-modal"
            style={{ '--zone-color': selectedZone.color } as React.CSSProperties}
            onClick={(e) => e.stopPropagation()}
            aria-label={selectedZone.title}
          >
            <div className="cyber-modal-header">
              <div>
                <span className="cyber-modal-eyebrow">{selectedZone.subtitle}</span>
                <h2>{selectedZone.title}</h2>
              </div>
              <button type="button" className="cyber-close-btn" onClick={() => onSelectZone(null)} aria-label="Close terminal">
                <X size={18} />
              </button>
            </div>

            <div className="cyber-modal-body">
              {selectedZone.kind === 'plaza' && (
                <>
                  <p className="cyber-lead">{settings.subtitle}</p>
                  <p>{settings.heroText}</p>
                  <div className="cyber-modal-actions">
                    <a className="cyber-btn primary" href="/about/">
                      <span>Full profile & timeline</span>
                      <ArrowUpRight size={15} />
                    </a>
                    <a className="cyber-btn" href="/blog/">
                      <span>Read project notes</span>
                    </a>
                  </div>
                </>
              )}

              {selectedZone.kind === 'project' && selectedZone.project && (
                <>
                  {safeUrl(selectedZone.project.image_url) && (
                    <img
                      className="cyber-project-img"
                      src={selectedZone.project.image_url}
                      alt={selectedZone.project.title}
                    />
                  )}
                  <p>{selectedZone.project.description}</p>
                  {selectedZone.project.metrics && (
                    <p className="cyber-metrics">
                      <Cpu size={14} /> {selectedZone.project.metrics}
                    </p>
                  )}
                  {selectedZone.project.technologies.length > 0 && (
                    <div className="cyber-tags">
                      {selectedZone.project.technologies.map((tech) => (
                        <span key={tech}>{tech}</span>
                      ))}
                    </div>
                  )}
                  <div className="cyber-modal-actions">
                    {safeUrl(selectedZone.project.liveUrl) && (
                      <a
                        className="cyber-btn primary"
                        href={safeUrl(selectedZone.project.liveUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <span>Launch Live Demo</span>
                        <ExternalLink size={15} />
                      </a>
                    )}
                    {safeUrl(selectedZone.project.githubUrl) && (
                      <a
                        className="cyber-btn"
                        href={safeUrl(selectedZone.project.githubUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <Github size={15} />
                        <span>GitHub</span>
                      </a>
                    )}
                    {posts.some((p) => p.slug === selectedZone.project?.id) && (
                      <a className="cyber-btn" href={`/blog/${selectedZone.project.id}/`}>
                        <span>Read Case Study</span>
                        <ArrowUpRight size={15} />
                      </a>
                    )}
                  </div>
                </>
              )}

              {selectedZone.kind === 'notes' && (
                <>
                  <p>{settings.blogDescription}</p>
                  <div className="cyber-notes-list">
                    {posts.slice(0, 4).map((post) => (
                      <a key={post.id} className="cyber-note-item" href={`/blog/${post.slug}/`}>
                        <div>
                          <strong>{post.title}</strong>
                          <p>{post.summary}</p>
                        </div>
                        <ArrowUpRight size={16} />
                      </a>
                    ))}
                  </div>
                  <div className="cyber-modal-actions">
                    <a className="cyber-btn primary" href="/blog/">
                      <span>Open All Notes</span>
                      <ArrowUpRight size={15} />
                    </a>
                  </div>
                </>
              )}

              {selectedZone.kind === 'comms' && (
                <>
                  <p>{settings.helloText}</p>
                  <div className="cyber-skills-grid">
                    {settings.skills.map((group) => (
                      <div key={group.title} className="cyber-skill-card">
                        <h3>{group.title}</h3>
                        <div className="cyber-tags">
                          {group.items.map((item) => (
                            <span key={item}>{item}</span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="cyber-modal-actions">
                    {safeUrl(settings.github) && (
                      <a className="cyber-btn" href={safeUrl(settings.github)} target="_blank" rel="noopener noreferrer">
                        <Github size={15} /> <span>GitHub</span>
                      </a>
                    )}
                    {safeUrl(settings.telegram) && (
                      <a className="cyber-btn" href={safeUrl(settings.telegram)} target="_blank" rel="noopener noreferrer">
                        <Send size={15} /> <span>Telegram</span>
                      </a>
                    )}
                    <a className="cyber-btn primary" href={`mailto:${settings.email}`}>
                      <Mail size={15} /> <span>{settings.email}</span>
                    </a>
                  </div>
                </>
              )}
            </div>
          </article>
        </div>
      )}
    </div>
  );
}
