import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import type { StoreSettings, StoreSettingsView } from '@dropallnight/shared';
import { api } from '@/lib/api';
import { Shell } from '@/components/Shell';
import { Switch, toast } from '@/components/ui';

type Draft = StoreSettingsView & { secrets: { aiKey?: string; sellerPass?: string; srPass?: string } };

const sections = [
  { id: 'orders', label: 'Sipariş kuralları' }, { id: 'warehouse', label: 'Depo ve teslimat' }, { id: 'ai', label: 'Müşteri mesajları' },
  { id: 'mail', label: 'Posta kutuları' }, { id: 'notify', label: 'Bildirimler' },
];

function Num({ label, value, onChange, hint, min, max, step }: { label: string; value: number; onChange: (v: number) => void; hint?: string; min?: number; max?: number; step?: number }) {
  return <div className="field"><label>{label}</label><input className="input mono" type="number" value={value} min={min} max={max} step={step ?? 1} onChange={e => onChange(Number(e.target.value))} />{hint && <span className="hint">{hint}</span>}</div>;
}
function Text({ label, value, onChange, hint, type = 'text', placeholder }: { label: string; value: string; onChange: (v: string) => void; hint?: string; type?: string; placeholder?: string }) {
  return <div className="field"><label>{label}</label><input className="input" type={type} value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)} autoComplete="off" />{hint && <span className="hint">{hint}</span>}</div>;
}

export function Settings() {
  const { storeId = '' } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['settings', storeId], queryFn: () => api.settings(storeId) });
  const [d, setD] = useState<Draft | null>(null);
  const [active, setActive] = useState('orders');
  useEffect(() => { if (q.data) setD({ ...structuredClone(q.data), secrets: {} }); }, [q.data]);
  const save = useMutation({
    mutationFn: async () => {
      if (!d) return;
      const { secrets, ai, sellerMailbox, sellerRunningMailbox, ...rest } = d;
      const { hasApiKey: _h, ...aiRest } = ai;
      const patch: Partial<StoreSettings> = {
        ...rest,
        ai: { ...aiRest, ...(secrets.aiKey ? { apiKey: secrets.aiKey } : {}) },
        ...(sellerMailbox ? { sellerMailbox: { ...stripMb(sellerMailbox), ...(secrets.sellerPass ? { password: secrets.sellerPass } : {}) } } : {}),
        ...(sellerRunningMailbox ? { sellerRunningMailbox: { ...stripMb(sellerRunningMailbox), ...(secrets.srPass ? { password: secrets.srPass } : {}) } } : {}),
      };
      return api.saveSettings(storeId, patch);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['settings', storeId] }); toast('Ayarlar kaydedildi'); },
  });
  const test = useMutation({ mutationFn: (which: 'seller' | 'sellerRunning') => api.testMailbox(storeId, which), onSuccess: (r) => toast(r.message) });
  if (!d) return <Shell title="Ayarlar"><div className="muted">Yükleniyor</div></Shell>;
  const set = (fn: (x: Draft) => void) => setD(prev => { const n = structuredClone(prev!); fn(n); return n; });
  const mb = (which: 'sellerMailbox' | 'sellerRunningMailbox') => d[which] ?? { host: 'imap.gmail.com', port: 993, secure: true, user: '', folder: 'INBOX', hasPassword: false };
  return (
    <Shell title="Ayarlar" actions={<button className="btn primary sm" disabled={save.isPending} onClick={() => save.mutate()}>Kaydet</button>}>
      <div className="settings">
        <nav className="settings-nav">{sections.map(s => <a key={s.id} href={`#${s.id}`} className={active === s.id ? 'active' : ''} onClick={() => setActive(s.id)}>{s.label}</a>)}</nav>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          <section id="orders" className="card pad section">
            <div><h2>Sipariş kuralları</h2><p>Satıcı maili geldikten sonra SellerRunning’in aynı siparişi bildirmesi beklenir.</p></div>
            <div className="form-grid">
              <Num label="SellerRunning bekleme süresi (dk)" value={d.srWaitMinutes} onChange={v => set(x => { x.srWaitMinutes = v; })} hint="“Sold, dispatch now” sonrası SellerRunning maili için beklenen süre" min={1} />
              <Num label="Zaman aşımı payı (dk)" value={d.srTimeoutMinutes} onChange={v => set(x => { x.srTimeoutMinutes = v; })} hint="Bekleme bitince bu kadar daha beklenir, sonra sipariş zaman aşımına düşer" min={1} />
              <div className="field"><label>Satın alma sonrası bayrak</label><select className="select" value={d.flagAfterPurchase} onChange={e => set(x => { x.flagAfterPurchase = e.target.value as Draft['flagAfterPurchase']; })}>{['Red', 'Gray', 'Green', 'Blue', 'Yellow', 'Purple', 'Orange'].map(f => <option key={f}>{f}</option>)}</select><span className="hint">SellerRunning siparişinde işaretlenir</span></div>
              <div className="field"><label>Teslimat sınırı</label><select className="select" value={d.deliveryLimit.mode} onChange={e => set(x => { x.deliveryLimit.mode = e.target.value as Draft['deliveryLimit']['mode']; })}><option value="days-before-deadline">UK son teslimden N gün önce</option><option value="max-days">En fazla N gün</option></select></div>
              {d.deliveryLimit.mode === 'max-days'
                ? <Num label="En fazla gün" value={d.deliveryLimit.maxDays} onChange={v => set(x => { x.deliveryLimit.maxDays = v; })} hint="amazon.com teslimatı bugünden en fazla bu kadar gün sonra olabilir" min={1} max={30} />
                : <Num label="Son teslimden kaç gün önce" value={d.deliveryLimit.daysBeforeDeadline} onChange={v => set(x => { x.deliveryLimit.daysBeforeDeadline = v; })} hint="Depoya varış, UK son teslim tarihinden en az bu kadar gün önce olmalı" min={0} max={30} />}
              <Num label="Kargo farkı toleransı (USD)" value={d.maxShippingDiffUSD} onChange={v => set(x => { x.maxShippingDiffUSD = v; })} hint="Comfyship fiyatı SellerRunning bütçesini bu kadar aşarsa onay beklenir" min={0} step={0.5} />
              <Num label="SR kargo çarpanı (GBP → USD)" value={d.gbpToUsdShippingFactor} onChange={v => set(x => { x.gbpToUsdShippingFactor = v; })} hint="SellerRunning kargo ücreti × çarpan = USD bütçe" min={0.5} max={3} step={0.01} />
              <div className="field full"><label>Mod</label><Switch checked={!d.dryRun} onChange={v => set(x => { x.dryRun = !v; })} label={d.dryRun ? 'Test modu: “Place your order” tıklanmaz' : 'Canlı: siparişler gerçekten satın alınır'} /></div>
            </div>
          </section>
          <section id="warehouse" className="card pad section">
            <div><h2>Depo ve teslimat</h2><p>amazon.com ödeme sayfasında doldurulan adres ve deponun paket kabul saatleri.</p></div>
            <div className="form-grid">
              <div className="field"><label>Hafta sonu</label><select className="select" value={d.weekend} onChange={e => set(x => { x.weekend = e.target.value as Draft['weekend']; })}><option value="sat-open">Cumartesi açık, Pazar kapalı</option><option value="closed">Hafta sonu kapalı</option><option value="both-open">Her gün açık</option></select></div>
              <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}><Num label="Açılış" value={d.warehouseHours.open} onChange={v => set(x => { x.warehouseHours.open = v; })} min={0} max={23} /><Num label="Kapanış" value={d.warehouseHours.close} onChange={v => set(x => { x.warehouseHours.close = v; })} min={1} max={24} /></div>
              <Text label="Alıcı adı" value={d.warehouse.name} onChange={v => set(x => { x.warehouse.name = v; })} hint="Sonuna CS numarası eklenir, örn. COMFYSHIP CS-379726" />
              <Text label="Telefon" value={d.warehouse.phone} onChange={v => set(x => { x.warehouse.phone = v; })} />
              <Text label="Adres satırı 1" value={d.warehouse.line1} onChange={v => set(x => { x.warehouse.line1 = v; })} />
              <Text label="Adres satırı 2" value={d.warehouse.line2} onChange={v => set(x => { x.warehouse.line2 = v; })} hint="Sonuna #CS-numara eklenir" />
              <Text label="Şehir" value={d.warehouse.city} onChange={v => set(x => { x.warehouse.city = v; })} />
              <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}><Text label="Eyalet" value={d.warehouse.state} onChange={v => set(x => { x.warehouse.state = v; })} /><Text label="Posta kodu" value={d.warehouse.zip} onChange={v => set(x => { x.warehouse.zip = v; })} /></div>
              <Num label="Depodan müşteriye (gün)" value={d.warehouse.daysToCustomer} onChange={v => set(x => { x.warehouse.daysToCustomer = v; })} hint="Bayrak kararında kullanılan ortalama UK transit süresi" min={1} max={30} />
              <Num label="Gri bayrak eşiği (gün)" value={d.warehouse.grayAfterDays} onChange={v => set(x => { x.warehouse.grayAfterDays = v; })} hint="Depoya varış bu kadar gün uzaksa Gri, yoksa Kırmızı" min={0} max={30} />
              <Text label="Comfyship gönderici adı" value={d.senderName} onChange={v => set(x => { x.senderName = v; })} />
              <Num label="Beyan değeri böleni" value={d.declaredValueDivisor} onChange={v => set(x => { x.declaredValueDivisor = v; })} hint="Comfyship formuna ürün fiyatı ÷ bölen yazılır (en az 5.01)" min={1} max={10} step={0.5} />
            </div>
          </section>
          <section id="ai" className="card pad section">
            <div><h2>Müşteri mesajları</h2><p>Gelen mesaj sınıflandırılır, sipariş kaydındaki gerçeklerle cevap taslağı yazılır. Olmamış bir şey vaat edilmez.</p></div>
            <div className="form-grid">
              <Text label="Anthropic API anahtarı" type="password" value={d.secrets.aiKey ?? ''} onChange={v => set(x => { x.secrets.aiKey = v; })} placeholder={d.ai.hasApiKey ? 'Kayıtlı anahtar var, değiştirmek için yazın' : 'sk-ant-…'} hint="Sunucuda şifreli saklanır, panele geri gönderilmez" />
              <Text label="Model" value={d.ai.model} onChange={v => set(x => { x.ai.model = v; })} hint="Varsayılan claude-opus-5-5" />
              <Text label="Mağaza görünen adı" value={d.ai.storeDisplayName} onChange={v => set(x => { x.ai.storeDisplayName = v; })} placeholder="Merrow UK" />
              <div className="field"><label>Gönderim</label><Switch checked={d.ai.autoSend} onChange={v => set(x => { x.ai.autoSend = v; })} label={d.ai.autoSend ? 'Taslak onaysız gönderilir' : 'Her taslak panelde onay bekler'} /><span className="hint">Başlangıçta kapalı tutun; birkaç gün taslakları okuyun</span></div>
              <div className="field full"><label>İmza</label><textarea className="textarea" rows={3} value={d.ai.signature} onChange={e => set(x => { x.ai.signature = e.target.value; })} /></div>
            </div>
          </section>
          <section id="mail" className="card pad section">
            <div><h2>Posta kutuları</h2><p>Sunucu iki posta kutusunu IMAP ile izler: satıcı hesabının maili (“Sold, dispatch now”, iade ve müşteri mesajları) ve SellerRunning hesabının maili (“Yeni bir siparişiniz var”, iade takibi). Gmail için uygulama şifresi kullanın.</p></div>
            {(['sellerMailbox', 'sellerRunningMailbox'] as const).map(which => {
              const m = mb(which); const secretKey = which === 'sellerMailbox' ? 'sellerPass' : 'srPass';
              return (
                <div key={which} className="section" style={{ paddingTop: 8, borderTop: '1px solid var(--hairline)' }}>
                  <h3>{which === 'sellerMailbox' ? 'Satıcı hesabı (amazon.co.uk)' : 'SellerRunning hesabı'}</h3>
                  <div className="form-grid">
                    <Text label="IMAP sunucusu" value={m.host} onChange={v => set(x => { x[which] = { ...mb(which), host: v }; })} />
                    <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}><Num label="Port" value={m.port} onChange={v => set(x => { x[which] = { ...mb(which), port: v }; })} /><Text label="Klasör" value={m.folder} onChange={v => set(x => { x[which] = { ...mb(which), folder: v }; })} /></div>
                    <Text label="Kullanıcı (e-posta)" value={m.user} onChange={v => set(x => { x[which] = { ...mb(which), user: v }; })} />
                    <Text label="Şifre" type="password" value={d.secrets[secretKey] ?? ''} onChange={v => set(x => { x.secrets[secretKey] = v; })} placeholder={m.hasPassword ? 'Kayıtlı şifre var' : 'Uygulama şifresi'} />
                    <div className="full" style={{ display: 'flex', gap: 8 }}><button className="btn sm" disabled={test.isPending || !m.user} onClick={() => test.mutate(which === 'sellerMailbox' ? 'seller' : 'sellerRunning')}>Bağlantıyı dene</button><span className="hint" style={{ alignSelf: 'center' }}>Önce kaydedin, sonra deneyin</span></div>
                  </div>
                </div>
              );
            })}
          </section>
          <section id="notify" className="card pad section">
            <div><h2>Bildirimler</h2><p>Bir sipariş kontrol gerektirdiğinde veya atlandığında mesaj gönderilir.</p></div>
            <div className="form-grid"><Text label="Discord webhook" value={d.notifications.discordWebhook ?? ''} onChange={v => set(x => { x.notifications.discordWebhook = v || undefined; })} placeholder="https://discord.com/api/webhooks/…" /></div>
            <div className="inline-note"><AlertTriangle /><span>Webhook adresi de bir sırdır; kimseyle paylaşmayın.</span></div>
          </section>
          <div className="save-bar"><button className="btn primary" disabled={save.isPending} onClick={() => save.mutate()}>Kaydet</button></div>
        </div>
      </div>
    </Shell>
  );
}

function stripMb(m: { hasPassword: boolean; host: string; port: number; secure: boolean; user: string; folder: string }) {
  const { hasPassword: _h, ...rest } = m; return rest;
}
