# 智能操作星1号 交易績效報告

幣安公開帶單員「智能操作星1号」（`leadPortfolioId` = `4892870556182209281`，公開帶單 PUBLIC）的跟單績效統計站。

- 網站：https://tt0xcatyi.github.io/zhineng-stats/
- 資料：`scripts/fetch_data.py` 抓幣安公開 Copy Trading API（無需金鑰，僅用 Python 標準庫），輸出 `data.json` / `data.js`。
- 永久歸檔：幣安公開介面只保留約 120 天的平倉明細，抓到的紀錄（目前專案與歷史專案 `history: true`）全部寫入 `data/historical_archive.json`（只增不刪），之後被幣安清掉也不會消失。
- 部分平倉：若帶單員分批減倉，尚未完全平倉的單（`closed` 為空）會標示為「部分平倉」，盈虧為目前已實現的部分，不計入平均持倉時間；可切換「僅已完全平倉」排除。
- 關聯私域專案：僅顯示摘要（公開介面不提供其逐筆明細）。
- 持倉：帶單員開啟「隱藏倉位」時，公開介面讀不到未平倉明細，網站顯示「持倉已隱藏（僅跟單可見）」，不會當成空倉。
- 自動更新：`.github/workflows/update-data.yml` 每 2 小時執行一次，資料有變才 commit。抓取失敗或明細為空時以非零結束，不覆寫舊資料。

本地預覽：`python3 scripts/fetch_data.py && python3 -m http.server`

> 僅為歷史績效統計，不構成投資建議。
