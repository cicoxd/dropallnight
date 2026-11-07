# Yol haritası ve açık sorular

Bu proje bitmiş bir ürün değil, değişecek bir iskelet. Aşağıdakiler sıraya konmayı bekliyor.

## Şimdi doğrulanması gerekenler (gerçek hesapla)

1. **Seçiciler.** amazon.com sepet/adres/teslimat/onay seçicileri caparbot 4.7.1'den geldi ve
   oradaki hâliyle çalışıyordu; SellerRunning bayrak kaydetme ve Seller Central mesaj gönderme
   seçicileri ise doğrulanmadı. İlk canlı denemeler test modunda, panelden izlenerek yapılmalı.
2. **Posta konuları.** "Sold, dispatch now", "(.UK) Yeni bir siparişiniz var", "Return authorisation
   notification", "[Önemli] RETURN - #…" kalıpları `classifyMail` içinde; Amazon müşteri mesajı
   maillerinin konu kalıbı gerçek örneklerle genişletilmeli.
3. **Komisyon ve satış tutarı.** SellerRunning sipariş sayfasından hangi alanların okunacağı
   (satış GBP, Amazon komisyonu) netleşince `detail` betiği güncellenecek.

## Planlanan

- **Comfyship fiyat girişi.** Şu an `declaredValueDivisor` ile otomatik (ürün fiyatı ÷ 4, en az
  5.01). Kullanıcı "daha sonra ayarlayacağız" dedi; panelden sipariş başına elle giriş seçeneği
  eklenebilir.
- **Depo sonrası kargo takibi.** Ayrı bir takip API'si yazılacak; `Order.trackingNumber` ve
  `shipped/delivered` geçişleri oradan beslenecek. Depodan çıkışı Comfyship sayfasından okuyan bir
  `track` işi de düşünülebilir (satıcı makinesi, günde birkaç kez).
- **İade oluşturma.** İade deposuna ulaşan ürün için yapılacak adımlar henüz tanımlanmadı.
- **Mağazadaki ürün sayısı.** Şu an elle/seed; SellerRunning ürün listesinden okuyan bir iş
  eklenmeli.
- **Bildirimler.** Discord var; Telegram ve e-posta kolay eklenir.
- **Roller.** `viewer` rolü var; ekip üyesi davet akışı panelde yok.
- **Çoklu pazar.** Şema `marketplace: 'UK'` ile başladı; DE/FR için adres ve para birimi
  ayarları mağaza seviyesine çekilmeli.

## Fikirler

- Sipariş başına "neden bu teslimat seçildi" açıklaması (seçenek listesi + eleme nedenleri).
- Kâr marjı düşük ürünler için uyarı eşiği (örn. kâr < 2 USD → panelde sarı).
- Günlük özet maili / Discord raporu: gece kaç sipariş alındı, kaçı kontrol bekliyor.
- Alıcı makinesi boşken "ürün fiyat kontrolü" işi: listedeki ürünlerin amazon.com fiyatını
  tarayıp SellerRunning'deki fiyatla karşılaştırma.
- Amazon hesabı için CAPTCHA/OTP gerektiğinde panelde ekran görüntüsüyle "insan gerekli" kartı
  (protokolde `screenshot` komutu zaten var).
- AI'nın her taslağı için "güven" skoru; düşükse otomatik gönderim kapalı kalsın.

## Açık sorular (sizden)

1. SellerRunning sipariş sayfasında satış tutarı ve komisyon hangi alanlarda? (Ekran görüntüsü yeter.)
2. Seller Central'da müşteriye cevap hangi sayfadan gönderiliyor? (URL + bir ekran görüntüsü.)
3. Amazon müşteri mesajı mailinin tam konu satırı nasıl? ("New message from…" vb.)
4. Comfyship fiyat girişi: sabit kural mı, sipariş başına elle mi?
5. Sunucu nerede çalışacak? (VPS + Postgres önerilir; Docker dosyası eklenebilir.)
