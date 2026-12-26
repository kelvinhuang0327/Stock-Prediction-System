# User Guide: Asset Doubling System

This guide explains how to operate the system effectively to find high-potential stocks ("飆股").

## 🕒 Daily Routine

### 1. Pre-Market (08:30 - 09:00)
-   **Data Sync**: `npm run sync` (Fetches latest TWSE data).
-   **Run Briefing**: `npm run brief`.
-   **Review Report**: Check `reports/` folder. Look for "Bullish" sentiment candidates.
-   **Check Market Status**: Is the TAIEX trend Bullish? (Safety Mode off?).

### 2. Market Hours (09:00 - 13:30)
-   **Open Dashboard**: `npm run dev` -> `http://localhost:3000`.
-   **Check "Ignition" Tab**: Look for stocks with the 🚀 rocket icon. These are breaking out *right now* with volume.
-   **Smart Money**: prioritize stocks with "Institutional Buying" (Big player support).
-   **Sizing**: Use the "Rec. Lot Size" calculator on the card. Do NOT oversize.

### 3. Post-Market (14:00+)
-   **Run Watchdog**: `npm run monitor` (or ensure it ran auto).
-   **Portfolio Review**: If any stock triggered a **Sell Alert**, place the sell order for next day (or after-hours).

## 📒 Recording Trades

On `/watchlist`, press the briefcase icon (交易記錄) on a stock to list, add, edit or delete its trades. It is a record only: nothing is sent to a broker.

-   **Types**: 買進 (buy), 賣出 (sell), 現金股利 (cash dividend), 股票股利 (stock dividend), 期初持股 (opening position: shares you already held).
-   **Average cost** is a moving average. Buy fees are part of the cost, a sell leaves the average unchanged, and a stock dividend adds shares at no cost.
-   **Realized profit** = shares sold x (price - average cost at that time) - fee - tax. **Unrealized profit** = shares x latest price - remaining cost, before any selling fees.
-   **Fee and tax** are filled in at the full statutory rate. Overwrite them with the numbers on your broker's statement, for example when you get a commission discount or the day-trade tax rate.
-   **Bond ETF tax** is filled in as 0 by trade date: passive bond ETFs (code ends in B) until 2036-12-31, active bond ETFs (code ends in D) from 2027-01-01 to 2036-12-31. Trades you already saved keep their tax.
-   **Order**: trades are replayed by date, and in the order you entered them within one day. Back-dated trades recalculate everything after them. A change that would sell more shares than you held on that day is refused.
-   **Example**: buy 1,000 @ 100 (fee 142), buy 1,000 @ 110 (fee 156), sell 500 @ 120 (fee 85, tax 180). Average cost = 210,298 / 2,000 = 105.149. Realized profit = 60,000 - 85 - 180 - 52,574.5 = 7,160.5.
-   **Existing holdings**: the average cost and shares you typed in earlier become one 期初持股 trade, dated on the last edit, with the same numbers. To replace it with your real trades, add the buys first, then delete the opening trade.
-   **Removing a stock** from the watchlist keeps its trades. Its realized profit and dividends stay in the page totals, and adding the stock again restores the position.
-   **Export**: 匯出交易 CSV downloads every trade; 匯出 CSV inside the dialog downloads one stock.

## 📅 Weekly Review

Open 每週回顧 (`/report/weekly`) from the navigation bar or the watchlist page. The first line says how much you made or lost this week and whether you beat the market. Use the arrows or 跳到日期 to choose another week, and 匯出 Markdown to save it.

-   **Return** is time-weighted, so adding or withdrawing money does not change it. After a large buy or sell, the amount and the return can point in different directions; the page says so when they do.
-   **資料不足** means a closing price is missing for more than 2 trading days. The page names the stock.
-   **下週注意** lists your active price alerts and holdings whose fundamental risk is elevated or high. It is not a forecast.

---

## ⚙️ Configuration & Tuning

The strategy behavior is defined in `src/lib/strategies/AssetDoublingStrategy.ts`.
You can adjust these constants to fit your style:

### 1. Risk Tolerance
-   `RISK_PER_TRADE_PERCENT`: Default `0.02` (2%). Increase to 0.03 for aggressive, reduce to 0.01 for conservative.
-   `TOTAL_CAPITAL`: Set this to your actual account size (Default `2,000,000`). This ensures "Rec. Lot Size" is accurate for YOU.

### 2. Strategy Sensitivity
-   `REVENUE_GROWTH_THRESHOLD`: Default `30` (30% YoY). Higher = Fewer, higher quality stocks.
-   `VOLATILITY_MULTIPLIER`: Default `2.0` (ATR Bands). Higher = Looser stops, fewer shakeouts.

### 3. Market Regime
-   In `src/lib/services/MarketStatusService.ts`, you can adjust the MA periods (20/60) if you prefer different trend definitions.

## ❓ FAQ

**Q: Why is the dashboard empty?**
A: Ensure you have data. Run `debug:twse` to verify connectivity (though real data usually comes from your detailed data pipeline). The mock data is used if no DB data exists.

**Q: I didn't get a LINE notification.**
A: LINE Notify was shut down on 2025-03-31, so old Notify tokens no longer work. Set `LINE_CHANNEL_ACCESS_TOKEN` and `LINE_TO_USER_ID` (LINE Messaging API) in `.env`, add your LINE Official Account as a friend, and press "Test Alert" on the settings page. Every attempt and its error is listed under Settings → 管理通知.

**Q: My price alert did not fire.**
A: The watchlist page shows when each alert was last checked, why it did not trigger, and the last send error. Alerts are checked against the closing price after each daily sync, or when you press "Check Prices" on the settings page. An alert closes only after at least one channel delivers it.

**Q: The watchlist page says the database has not been upgraded.**
A: Back up the database file, then follow "升級既有資料庫" in the README. Your holdings stay visible until then.

**Q: "Market Correction" warning appeared.**
A: This is normal. The system automatically reduced your suggested position size by 50%. You can still trade, just smaller.
