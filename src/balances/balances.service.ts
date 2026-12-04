import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export interface BalanceQueryOptions {
  startDate?: string;
  endDate?: string;
}

@Injectable()
export class BalancesService {
  constructor(private prisma: PrismaService) {}

  private buildDateRange(startDateStr?: string, endDateStr?: string) {
    let gte: Date | undefined;
    let lte: Date | undefined;

    if (startDateStr && /^\d{4}-\d{2}-\d{2}$/.test(startDateStr)) {
      gte = new Date(`${startDateStr}T00:00:00.000Z`);
    } else if (startDateStr) {
      const parsed = new Date(startDateStr);
      if (!isNaN(parsed.getTime())) {
        parsed.setUTCHours(0, 0, 0, 0);
        gte = parsed;
      }
    }

    if (endDateStr && /^\d{4}-\d{2}-\d{2}$/.test(endDateStr)) {
      lte = new Date(`${endDateStr}T23:59:59.999Z`);
    } else if (endDateStr) {
      const parsed = new Date(endDateStr);
      if (!isNaN(parsed.getTime())) {
        parsed.setUTCHours(23, 59, 59, 999);
        lte = parsed;
      }
    }

    return { gte, lte };
  }

  private toDateKey(d: Date): string {
    const year = d.getUTCFullYear();
    const month = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  private toMonthKey(d: Date): string {
    const year = d.getUTCFullYear();
    const month = String(d.getUTCMonth() + 1).padStart(2, '0');
    return `${year}-${month}`;
  }

  private getWeekStartKey(d: Date): string {
    const copy = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    const day = copy.getUTCDay();
    const diffToMonday = day === 0 ? -6 : 1 - day;
    copy.setUTCDate(copy.getUTCDate() + diffToMonday);
    return this.toDateKey(copy);
  }

  async getBalance(userId: string, options: BalanceQueryOptions) {
    const { gte, lte } = this.buildDateRange(options.startDate, options.endDate);

    const dateFilter =
      gte || lte
        ? {
            ...(gte && { gte }),
            ...(lte && { lte }),
          }
        : undefined;

    const eggLayingDateFilter =
      options.startDate || options.endDate
        ? {
            ...(options.startDate && { gte: options.startDate.slice(0, 10) }),
            ...(options.endDate && { lte: options.endDate.slice(0, 10) }),
          }
        : undefined;

    const [
      sales,
      eggPurchases,
      feedBags,
      chickens,
      cartons,
      employeePayments,
      vaccineApplications,
      otherExpenses,
      eggLayings,
    ] = await Promise.all([
      this.prisma.sale.findMany({
        where: { userId, ...(dateFilter && { date: dateFilter }) },
        select: {
          id: true,
          date: true,
          totalAmount: true,
          amountPaid: true,
          remainingAmount: true,
          status: true,
          Extra: true,
          N1: true,
          N2: true,
          N3: true,
          N4: true,
          buyer: { select: { id: true, name: true } },
        },
      }),
      this.prisma.eggPurchase.findMany({
        where: { userId, ...(dateFilter && { date: dateFilter }) },
        select: {
          id: true,
          date: true,
          totalCost: true,
          amountPaid: true,
          remainingAmount: true,
          expectedRevenue: true,
          estimatedProfit: true,
          Extra: true,
          N1: true,
          N2: true,
          N3: true,
          N4: true,
        },
      }),
      this.prisma.feedBag.findMany({
        where: { userId, ...(dateFilter && { date: dateFilter }) },
        select: {
          id: true,
          date: true,
          totalAmount: true,
          amountPaid: true,
          remainingAmount: true,
          amount: true,
        },
      }),
      this.prisma.chicken.findMany({
        where: { userId, ...(dateFilter && { date: dateFilter }) },
        select: {
          id: true,
          date: true,
          totalCost: true,
          amountPaid: true,
          remainingAmount: true,
          amount: true,
        },
      }),
      this.prisma.carton.findMany({
        where: { userId, ...(dateFilter && { date: dateFilter }) },
        select: {
          id: true,
          date: true,
          totalAmount: true,
          amountPaid: true,
          remainingAmount: true,
        },
      }),
      this.prisma.employeePayment.findMany({
        where: { userId, ...(dateFilter && { date: dateFilter }) },
        select: {
          id: true,
          date: true,
          amount: true,
          description: true,
        },
      }),
      this.prisma.vaccineApplication.findMany({
        where: { userId, ...(dateFilter && { dateApplied: dateFilter }) },
        select: {
          id: true,
          dateApplied: true,
          totalCost: true,
          vaccineCost: true,
          labourCost: true,
        },
      }),
      this.prisma.expense.findMany({
        where: { userId, ...(dateFilter && { date: dateFilter }) },
        select: {
          id: true,
          date: true,
          totalAmount: true,
          name: true,
          category: { select: { id: true, name: true } },
        },
      }),
      this.prisma.eggLaying.findMany({
        where: { userId, ...(eggLayingDateFilter && { date: eggLayingDateFilter }) },
        select: {
          date: true,
          boxes: true,
          cartons: true,
        },
      }),
    ]);

    // 1. Income / Revenue (Sales)
    let totalRevenue = 0;
    let totalCollected = 0;
    let totalReceivable = 0;
    let totalBoxesSold = 0;
    let paidSalesCount = 0;
    let pendingSalesCount = 0;

    const buyerRevenueMap: Record<string, { name: string; revenue: number; paid: number; debt: number; boxes: number; count: number }> = {};

    for (const s of sales) {
      const rev = Number(s.totalAmount) || 0;
      const paid = Number(s.amountPaid) || 0;
      const rem = Number(s.remainingAmount) || 0;
      const boxes =
        (Number(s.Extra) || 0) +
        (Number(s.N1) || 0) +
        (Number(s.N2) || 0) +
        (Number(s.N3) || 0) +
        (Number(s.N4) || 0);

      totalRevenue += rev;
      totalCollected += paid;
      totalReceivable += rem;
      totalBoxesSold += boxes;

      if (s.status === 'PAID' || rem <= 0) {
        paidSalesCount++;
      } else {
        pendingSalesCount++;
      }

      if (s.buyer) {
        if (!buyerRevenueMap[s.buyer.id]) {
          buyerRevenueMap[s.buyer.id] = {
            name: s.buyer.name,
            revenue: 0,
            paid: 0,
            debt: 0,
            boxes: 0,
            count: 0,
          };
        }
        buyerRevenueMap[s.buyer.id].revenue += rev;
        buyerRevenueMap[s.buyer.id].paid += paid;
        buyerRevenueMap[s.buyer.id].debt += rem;
        buyerRevenueMap[s.buyer.id].boxes += boxes;
        buyerRevenueMap[s.buyer.id].count += 1;
      }
    }

    // 2. Expenses by category (both total accrued & actually paid/payable)
    const eggPurchasesTotal = eggPurchases.reduce((s, x) => s + (Number(x.totalCost) || 0), 0);
    const eggPurchasesPaid = eggPurchases.reduce((s, x) => s + (Number(x.amountPaid) || 0), 0);
    const eggPurchasesDebt = eggPurchases.reduce((s, x) => s + (Number(x.remainingAmount) || 0), 0);
    const totalBoxesPurchased = eggPurchases.reduce(
      (s, x) =>
        s +
        (Number(x.Extra) || 0) +
        (Number(x.N1) || 0) +
        (Number(x.N2) || 0) +
        (Number(x.N3) || 0) +
        (Number(x.N4) || 0),
      0,
    );

    const feedBagsTotal = feedBags.reduce((s, x) => s + (Number(x.totalAmount) || 0), 0);
    const feedBagsPaid = feedBags.reduce((s, x) => s + (Number(x.amountPaid) || 0), 0);
    const feedBagsDebt = feedBags.reduce((s, x) => s + (Number(x.remainingAmount) || 0), 0);

    const chickensTotal = chickens.reduce((s, x) => s + (Number(x.totalCost) || 0), 0);
    const chickensPaid = chickens.reduce((s, x) => s + (Number(x.amountPaid) || 0), 0);
    const chickensDebt = chickens.reduce((s, x) => s + (Number(x.remainingAmount) || 0), 0);

    const cartonsTotal = cartons.reduce((s, x) => s + (Number(x.totalAmount) || 0), 0);
    const cartonsPaid = cartons.reduce((s, x) => s + (Number(x.amountPaid) || 0), 0);
    const cartonsDebt = cartons.reduce((s, x) => s + (Number(x.remainingAmount) || 0), 0);

    const employeesTotal = employeePayments.reduce((s, x) => s + (Number(x.amount) || 0), 0);
    const vaccinesTotal = vaccineApplications.reduce((s, x) => s + (Number(x.totalCost) || 0), 0);
    const otherExpensesTotal = otherExpenses.reduce((s, x) => s + (Number(x.totalAmount) || 0), 0);

    const otherByCategoryMap: Record<string, number> = {};
    for (const exp of otherExpenses) {
      const catName = exp.category?.name || 'Sin categoría';
      otherByCategoryMap[catName] = (otherByCategoryMap[catName] || 0) + (Number(exp.totalAmount) || 0);
    }

    const totalExpenses =
      eggPurchasesTotal +
      feedBagsTotal +
      chickensTotal +
      cartonsTotal +
      employeesTotal +
      vaccinesTotal +
      otherExpensesTotal;

    const totalExpensesPaid =
      eggPurchasesPaid +
      feedBagsPaid +
      chickensPaid +
      cartonsPaid +
      employeesTotal +
      vaccinesTotal +
      otherExpensesTotal;

    const totalPayable =
      eggPurchasesDebt + feedBagsDebt + chickensDebt + cartonsDebt;

    // 3. Profitability metrics
    const netProfit = totalRevenue - totalExpenses;
    const cashFlowNet = totalCollected - totalExpensesPaid;
    const profitMarginPercent =
      totalRevenue > 0 ? (netProfit / totalRevenue) * 100 : totalExpenses > 0 ? -100 : 0;
    const roiPercent =
      totalExpenses > 0 ? (netProfit / totalExpenses) * 100 : totalRevenue > 0 ? 100 : 0;
    const collectionRatePercent =
      totalRevenue > 0 ? (totalCollected / totalRevenue) * 100 : 0;

    // Operational profit excluding chicken capital investment (useful when buying a new flock)
    const operationalExpenses = totalExpenses - chickensTotal;
    const operationalProfit = totalRevenue - operationalExpenses;
    const operationalMarginPercent =
      totalRevenue > 0 ? (operationalProfit / totalRevenue) * 100 : 0;

    // 4. Egg production in period
    const totalBoxesProduced = eggLayings.reduce(
      (s, e) => s + (Number(e.boxes) || 0) + (Number(e.cartons) || 0) / 12,
      0,
    );

    // 5. Breakdown list for easy UI rendering
    const expenseBreakdown = [
      {
        key: 'eggPurchases',
        label: 'Compra de Huevos',
        total: eggPurchasesTotal,
        paid: eggPurchasesPaid,
        pending: eggPurchasesDebt,
        count: eggPurchases.length,
        percentage: totalExpenses > 0 ? (eggPurchasesTotal / totalExpenses) * 100 : 0,
      },
      {
        key: 'feedBags',
        label: 'Alimento (Bolsas)',
        total: feedBagsTotal,
        paid: feedBagsPaid,
        pending: feedBagsDebt,
        count: feedBags.length,
        percentage: totalExpenses > 0 ? (feedBagsTotal / totalExpenses) * 100 : 0,
      },
      {
        key: 'chickens',
        label: 'Compra de Gallinas',
        total: chickensTotal,
        paid: chickensPaid,
        pending: chickensDebt,
        count: chickens.length,
        percentage: totalExpenses > 0 ? (chickensTotal / totalExpenses) * 100 : 0,
      },
      {
        key: 'employeePayments',
        label: 'Sueldos y Adelantos',
        total: employeesTotal,
        paid: employeesTotal,
        pending: 0,
        count: employeePayments.length,
        percentage: totalExpenses > 0 ? (employeesTotal / totalExpenses) * 100 : 0,
      },
      {
        key: 'cartons',
        label: 'Maples y Cartones',
        total: cartonsTotal,
        paid: cartonsPaid,
        pending: cartonsDebt,
        count: cartons.length,
        percentage: totalExpenses > 0 ? (cartonsTotal / totalExpenses) * 100 : 0,
      },
      {
        key: 'vaccines',
        label: 'Vacunas y Sanidad',
        total: vaccinesTotal,
        paid: vaccinesTotal,
        pending: 0,
        count: vaccineApplications.length,
        percentage: totalExpenses > 0 ? (vaccinesTotal / totalExpenses) * 100 : 0,
      },
      {
        key: 'other',
        label: 'Otros Gastos',
        total: otherExpensesTotal,
        paid: otherExpensesTotal,
        pending: 0,
        count: otherExpenses.length,
        percentage: totalExpenses > 0 ? (otherExpensesTotal / totalExpenses) * 100 : 0,
        subCategories: Object.entries(otherByCategoryMap)
          .map(([name, total]) => ({ name, total }))
          .sort((a, b) => b.total - a.total),
      },
    ].sort((a, b) => b.total - a.total);

    // 6. Time-series grouping (auto-granularity based on range length: day / week / month)
    let rangeDays = 90;
    if (gte && lte) {
      rangeDays = Math.max(1, Math.ceil((lte.getTime() - gte.getTime()) / 86400000));
    } else {
      // Infer range from data if "all"
      const allDates: number[] = [
        ...sales.map((x) => new Date(x.date).getTime()),
        ...eggPurchases.map((x) => new Date(x.date).getTime()),
        ...feedBags.map((x) => new Date(x.date).getTime()),
        ...chickens.map((x) => new Date(x.date).getTime()),
        ...cartons.map((x) => new Date(x.date).getTime()),
        ...employeePayments.map((x) => new Date(x.date).getTime()),
        ...vaccineApplications.map((x) => new Date(x.dateApplied).getTime()),
        ...otherExpenses.map((x) => new Date(x.date).getTime()),
      ].filter((t) => !isNaN(t));

      if (allDates.length > 1) {
        const minT = Math.min(...allDates);
        const maxT = Math.max(...allDates);
        rangeDays = Math.max(1, Math.ceil((maxT - minT) / 86400000));
      } else {
        rangeDays = 30;
      }
    }

    const granularity: 'day' | 'week' | 'month' =
      rangeDays <= 35 ? 'day' : rangeDays <= 120 ? 'week' : 'month';

    const getBucketKey = (dateVal: Date | string): string => {
      const d = new Date(dateVal);
      if (granularity === 'day') return this.toDateKey(d);
      if (granularity === 'week') return this.getWeekStartKey(d);
      return this.toMonthKey(d);
    };

    const seriesMap: Record<string, { revenue: number; expenses: number }> = {};
    const addPoint = (dateVal: Date | string, type: 'revenue' | 'expenses', value: number) => {
      if (!value) return;
      const key = getBucketKey(dateVal);
      if (!seriesMap[key]) {
        seriesMap[key] = { revenue: 0, expenses: 0 };
      }
      seriesMap[key][type] += value;
    };

    for (const s of sales) addPoint(s.date, 'revenue', Number(s.totalAmount) || 0);
    for (const ep of eggPurchases) addPoint(ep.date, 'expenses', Number(ep.totalCost) || 0);
    for (const fb of feedBags) addPoint(fb.date, 'expenses', Number(fb.totalAmount) || 0);
    for (const ch of chickens) addPoint(ch.date, 'expenses', Number(ch.totalCost) || 0);
    for (const ca of cartons) addPoint(ca.date, 'expenses', Number(ca.totalAmount) || 0);
    for (const em of employeePayments) addPoint(em.date, 'expenses', Number(em.amount) || 0);
    for (const va of vaccineApplications) addPoint(va.dateApplied, 'expenses', Number(va.totalCost) || 0);
    for (const oe of otherExpenses) addPoint(oe.date, 'expenses', Number(oe.totalAmount) || 0);

    const monthShortNames = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

    const formatBucketLabel = (key: string): string => {
      if (granularity === 'month') {
        const [y, m] = key.split('-');
        return `${monthShortNames[Number(m) - 1] || m} ${y.slice(2)}`;
      }
      const [, m, d] = key.split('-');
      if (granularity === 'week') {
        return `Sem ${d}/${m}`;
      }
      return `${d}/${m}`;
    };

    const timeline = Object.entries(seriesMap)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, val]) => ({
        key,
        label: formatBucketLabel(key),
        revenue: Math.round(val.revenue),
        expenses: Math.round(val.expenses),
        profit: Math.round(val.revenue - val.expenses),
      }));

    const topBuyers = Object.entries(buyerRevenueMap)
      .map(([buyerId, info]) => ({ buyerId, ...info }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);

    return {
      range: {
        startDate: options.startDate || null,
        endDate: options.endDate || null,
        granularity,
      },
      summary: {
        totalRevenue,
        totalCollected,
        totalReceivable,
        totalExpenses,
        totalExpensesPaid,
        totalPayable,
        netProfit,
        cashFlowNet,
        profitMarginPercent,
        roiPercent,
        collectionRatePercent,
        operationalExpenses,
        operationalProfit,
        operationalMarginPercent,
        salesCount: sales.length,
        paidSalesCount,
        pendingSalesCount,
        averageTicket: sales.length > 0 ? totalRevenue / sales.length : 0,
      },
      production: {
        totalBoxesSold: Number(totalBoxesSold.toFixed(2)),
        totalBoxesPurchased: Number(totalBoxesPurchased.toFixed(2)),
        totalBoxesProduced: Number(totalBoxesProduced.toFixed(2)),
        avgRevenuePerBox: totalBoxesSold > 0 ? totalRevenue / totalBoxesSold : 0,
        avgNetProfitPerBox: totalBoxesSold > 0 ? netProfit / totalBoxesSold : 0,
      },
      expenseBreakdown,
      timeline,
      topBuyers,
    };
  }

  async getWeeklyEggUnitCost(
    userId: string,
    weekStartStr?: string,
    weeksCount = 1,
  ) {
    // Normalize anchor Monday in UTC
    let anchorMonday: Date;
    if (weekStartStr && /^\d{4}-\d{2}-\d{2}$/.test(weekStartStr)) {
      const [y, m, d] = weekStartStr.split('-').map(Number);
      const parsed = new Date(Date.UTC(y, m - 1, d));
      const day = parsed.getUTCDay();
      const diffToMonday = day === 0 ? -6 : 1 - day;
      parsed.setUTCDate(parsed.getUTCDate() + diffToMonday);
      anchorMonday = parsed;
    } else {
      const now = new Date();
      const utcToday = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
      );
      const day = utcToday.getUTCDay();
      const diffToMonday = day === 0 ? -6 : 1 - day;
      utcToday.setUTCDate(utcToday.getUTCDate() + diffToMonday);
      anchorMonday = utcToday;
    }

    const weekEnd = new Date(anchorMonday);
    weekEnd.setUTCDate(weekEnd.getUTCDate() + 6);
    weekEnd.setUTCHours(23, 59, 59, 999);

    const periodStart = new Date(anchorMonday);
    periodStart.setUTCDate(periodStart.getUTCDate() - (weeksCount - 1) * 7);
    periodStart.setUTCHours(0, 0, 0, 0);

    // Always query an 8-week (or weeksCount, whichever is larger) window ending at weekEnd
    const historyWeeks = Math.max(8, weeksCount);
    const historyStart = new Date(anchorMonday);
    historyStart.setUTCDate(historyStart.getUTCDate() - (historyWeeks - 1) * 7);
    historyStart.setUTCHours(0, 0, 0, 0);

    const historyStartKey = this.toDateKey(historyStart);
    const weekEndKey = this.toDateKey(weekEnd);
    const periodStartKey = this.toDateKey(periodStart);
    const weekStartKey = this.toDateKey(anchorMonday);

    const dateFilter = { gte: historyStart, lte: weekEnd };

    const [
      feedBags,
      employeePayments,
      cartons,
      vaccineApplications,
      otherExpenses,
      chickensBought,
      eggLayings,
      sales,
      arrivedChickens,
      arrivedDeaths,
    ] = await Promise.all([
      this.prisma.feedBag.findMany({
        where: { userId, date: dateFilter },
        select: { date: true, totalAmount: true, amount: true },
      }),
      this.prisma.employeePayment.findMany({
        where: { userId, date: dateFilter },
        select: { date: true, amount: true },
      }),
      this.prisma.carton.findMany({
        where: { userId, date: dateFilter },
        select: { date: true, totalAmount: true },
      }),
      this.prisma.vaccineApplication.findMany({
        where: { userId, dateApplied: dateFilter },
        select: { dateApplied: true, totalCost: true },
      }),
      this.prisma.expense.findMany({
        where: { userId, date: dateFilter },
        select: {
          date: true,
          totalAmount: true,
          category: { select: { name: true } },
        },
      }),
      this.prisma.chicken.findMany({
        where: { userId, date: dateFilter },
        select: { date: true, totalCost: true },
      }),
      this.prisma.eggLaying.findMany({
        where: {
          userId,
          date: { gte: historyStartKey, lte: weekEndKey },
        },
        select: { date: true, boxes: true, cartons: true },
      }),
      this.prisma.sale.findMany({
        where: { userId, date: dateFilter },
        select: {
          date: true,
          totalAmount: true,
          Extra: true,
          N1: true,
          N2: true,
          N3: true,
          N4: true,
        },
      }),
      this.prisma.chicken.aggregate({
        where: { userId, hasArrived: true },
        _sum: { amount: true },
      }),
      this.prisma.chickenDeath.aggregate({
        where: { userId, chicken: { hasArrived: true } },
        _sum: { amount: true },
      }),
    ]);

    const activeChickensCount = Math.max(
      0,
      (arrivedChickens._sum.amount ?? 0) - (arrivedDeaths._sum.amount ?? 0),
    );

    const isInPeriod = (dateKey: string) =>
      dateKey >= periodStartKey && dateKey <= weekEndKey;

    // 1. Aggregate selected period production (grouped by distinct day)
    const dailyEggsMap: Record<string, number> = {};
    for (const el of eggLayings) {
      const dKey = el.date.slice(0, 10);
      if (!isInPeriod(dKey)) continue;
      const eggs = (Number(el.boxes) || 0) * 360 + (Number(el.cartons) || 0) * 30;
      dailyEggsMap[dKey] = (dailyEggsMap[dKey] || 0) + eggs;
    }

    const recordedDaysCount = Object.keys(dailyEggsMap).length;
    const totalRecordedEggs = Object.values(dailyEggsMap).reduce((s, e) => s + e, 0);
    const totalRecordedBoxes = totalRecordedEggs / 360;
    const avgDailyEggs = recordedDaysCount > 0 ? totalRecordedEggs / recordedDaysCount : 0;
    const avgDailyBoxes = avgDailyEggs / 360;
    const weeklyEstimatedEggs = avgDailyEggs * 7;
    const weeklyEstimatedBoxes = weeklyEstimatedEggs / 360;
    const layingRatePercent =
      activeChickensCount > 0 && avgDailyEggs > 0
        ? Math.min(100, (avgDailyEggs / activeChickensCount) * 100)
        : 0;

    // 2. Aggregate selected period costs (raw total + weekly average)
    const sumInPeriod = <T>(
      items: T[],
      getDate: (item: T) => Date,
      getVal: (item: T) => number,
    ) => {
      let sum = 0;
      let count = 0;
      for (const item of items) {
        const dKey = this.toDateKey(new Date(getDate(item)));
        if (isInPeriod(dKey)) {
          sum += Number(getVal(item)) || 0;
          count++;
        }
      }
      return { total: sum, weekly: sum / weeksCount, count };
    };

    const feedStats = sumInPeriod(feedBags, (x) => x.date, (x) => x.totalAmount);
    const employeeStats = sumInPeriod(employeePayments, (x) => x.date, (x) => x.amount);
    const cartonStats = sumInPeriod(cartons, (x) => x.date, (x) => x.totalAmount);
    const vaccineStats = sumInPeriod(vaccineApplications, (x) => x.dateApplied, (x) => x.totalCost);
    const otherStats = sumInPeriod(otherExpenses, (x) => x.date, (x) => x.totalAmount);
    const chickenStats = sumInPeriod(chickensBought, (x) => x.date, (x) => x.totalCost);

    const otherSubMap: Record<string, number> = {};
    for (const oe of otherExpenses) {
      const dKey = this.toDateKey(new Date(oe.date));
      if (!isInPeriod(dKey)) continue;
      const name = oe.category?.name || 'Sin categoría';
      otherSubMap[name] = (otherSubMap[name] || 0) + (Number(oe.totalAmount) || 0);
    }

    const weeklyProductionCost =
      feedStats.weekly +
      employeeStats.weekly +
      cartonStats.weekly +
      vaccineStats.weekly +
      otherStats.weekly;

    const periodProductionCost =
      feedStats.total +
      employeeStats.total +
      cartonStats.total +
      vaccineStats.total +
      otherStats.total;

    const costPerEgg =
      weeklyEstimatedEggs > 0 ? weeklyProductionCost / weeklyEstimatedEggs : 0;
    const costPerCarton = costPerEgg * 30;
    const costPerBox = costPerEgg * 360;

    // 3. Sale price reference in the same period
    let periodSalesRevenue = 0;
    let periodSalesBoxes = 0;
    for (const s of sales) {
      const dKey = this.toDateKey(new Date(s.date));
      if (!isInPeriod(dKey)) continue;
      const boxes =
        (Number(s.Extra) || 0) +
        (Number(s.N1) || 0) +
        (Number(s.N2) || 0) +
        (Number(s.N3) || 0) +
        (Number(s.N4) || 0);
      periodSalesRevenue += Number(s.totalAmount) || 0;
      periodSalesBoxes += boxes;
    }

    const avgSalePricePerBox =
      periodSalesBoxes > 0 ? periodSalesRevenue / periodSalesBoxes : 0;
    const avgSalePricePerCarton = avgSalePricePerBox / 12;
    const avgSalePricePerEgg = avgSalePricePerBox / 360;

    // 4. Build 8-week trend history
    const weeklyHistory: Array<{
      weekStart: string;
      weekEnd: string;
      label: string;
      recordedDays: number;
      avgDailyEggs: number;
      weeklyEstimatedEggs: number;
      weeklyEstimatedBoxes: number;
      productionCost: number;
      feedCost: number;
      costPerEgg: number;
      costPerCarton: number;
      costPerBox: number;
    }> = [];

    for (let i = 7; i >= 0; i--) {
      const wStart = new Date(anchorMonday);
      wStart.setUTCDate(wStart.getUTCDate() - i * 7);
      const wEnd = new Date(wStart);
      wEnd.setUTCDate(wEnd.getUTCDate() + 6);

      const wsKey = this.toDateKey(wStart);
      const weKey = this.toDateKey(wEnd);
      const inWeek = (k: string) => k >= wsKey && k <= weKey;

      const wDailyEggs: Record<string, number> = {};
      for (const el of eggLayings) {
        const k = el.date.slice(0, 10);
        if (!inWeek(k)) continue;
        wDailyEggs[k] =
          (wDailyEggs[k] || 0) +
          (Number(el.boxes) || 0) * 360 +
          (Number(el.cartons) || 0) * 30;
      }

      const wRecordedDays = Object.keys(wDailyEggs).length;
      const wRecordedTotal = Object.values(wDailyEggs).reduce((s, v) => s + v, 0);
      const wAvgDaily = wRecordedDays > 0 ? wRecordedTotal / wRecordedDays : 0;
      const wEstEggs = wAvgDaily * 7;

      const wFeed = feedBags
        .filter((x) => inWeek(this.toDateKey(new Date(x.date))))
        .reduce((s, x) => s + (Number(x.totalAmount) || 0), 0);
      const wEmp = employeePayments
        .filter((x) => inWeek(this.toDateKey(new Date(x.date))))
        .reduce((s, x) => s + (Number(x.amount) || 0), 0);
      const wCarton = cartons
        .filter((x) => inWeek(this.toDateKey(new Date(x.date))))
        .reduce((s, x) => s + (Number(x.totalAmount) || 0), 0);
      const wVacc = vaccineApplications
        .filter((x) => inWeek(this.toDateKey(new Date(x.dateApplied))))
        .reduce((s, x) => s + (Number(x.totalCost) || 0), 0);
      const wOther = otherExpenses
        .filter((x) => inWeek(this.toDateKey(new Date(x.date))))
        .reduce((s, x) => s + (Number(x.totalAmount) || 0), 0);

      const wCost = wFeed + wEmp + wCarton + wVacc + wOther;
      const wCostPerEgg = wEstEggs > 0 ? wCost / wEstEggs : 0;

      const [, sm, sd] = wsKey.split('-');
      weeklyHistory.push({
        weekStart: wsKey,
        weekEnd: weKey,
        label: `Sem ${sd}/${sm}`,
        recordedDays: wRecordedDays,
        avgDailyEggs: Math.round(wAvgDaily),
        weeklyEstimatedEggs: Math.round(wEstEggs),
        weeklyEstimatedBoxes: Number((wEstEggs / 360).toFixed(2)),
        productionCost: Math.round(wCost),
        feedCost: Math.round(wFeed),
        costPerEgg: Number(wCostPerEgg.toFixed(2)),
        costPerCarton: Math.round(wCostPerEgg * 30),
        costPerBox: Math.round(wCostPerEgg * 360),
      });
    }

    const costBreakdown = [
      {
        key: 'feedBags',
        label: 'Alimento (Bolsas)',
        periodTotal: feedStats.total,
        weeklyAmount: feedStats.weekly,
        count: feedStats.count,
        includedByDefault: true,
      },
      {
        key: 'employeePayments',
        label: 'Sueldos y Mano de Obra',
        periodTotal: employeeStats.total,
        weeklyAmount: employeeStats.weekly,
        count: employeeStats.count,
        includedByDefault: true,
      },
      {
        key: 'cartons',
        label: 'Maples y Cartones',
        periodTotal: cartonStats.total,
        weeklyAmount: cartonStats.weekly,
        count: cartonStats.count,
        includedByDefault: true,
      },
      {
        key: 'vaccines',
        label: 'Vacunas y Sanidad',
        periodTotal: vaccineStats.total,
        weeklyAmount: vaccineStats.weekly,
        count: vaccineStats.count,
        includedByDefault: true,
      },
      {
        key: 'other',
        label: 'Otros Gastos Operativos',
        periodTotal: otherStats.total,
        weeklyAmount: otherStats.weekly,
        count: otherStats.count,
        includedByDefault: true,
        subCategories: Object.entries(otherSubMap)
          .map(([name, total]) => ({ name, total, weekly: total / weeksCount }))
          .sort((a, b) => b.total - a.total),
      },
      {
        key: 'chickens',
        label: 'Compra de Gallinas (Inversión)',
        periodTotal: chickenStats.total,
        weeklyAmount: chickenStats.weekly,
        count: chickenStats.count,
        includedByDefault: false,
      },
    ];

    return {
      range: {
        weekStart: weekStartKey,
        weekEnd: weekEndKey,
        periodStart: periodStartKey,
        weeksCount,
        totalDaysInPeriod: weeksCount * 7,
      },
      production: {
        recordedDaysCount,
        totalRecordedEggs: Math.round(totalRecordedEggs),
        totalRecordedBoxes: Number(totalRecordedBoxes.toFixed(2)),
        avgDailyEggs: Math.round(avgDailyEggs),
        avgDailyBoxes: Number(avgDailyBoxes.toFixed(2)),
        weeklyEstimatedEggs: Math.round(weeklyEstimatedEggs),
        weeklyEstimatedBoxes: Number(weeklyEstimatedBoxes.toFixed(2)),
        activeChickensCount,
        layingRatePercent: Number(layingRatePercent.toFixed(1)),
      },
      costs: {
        periodProductionCost,
        weeklyProductionCost,
        costPerEgg: Number(costPerEgg.toFixed(2)),
        costPerCarton: Number(costPerCarton.toFixed(2)),
        costPerBox: Number(costPerBox.toFixed(2)),
      },
      salesReference: {
        boxesSold: Number(periodSalesBoxes.toFixed(2)),
        avgSalePricePerEgg: Number(avgSalePricePerEgg.toFixed(2)),
        avgSalePricePerCarton: Number(avgSalePricePerCarton.toFixed(2)),
        avgSalePricePerBox: Number(avgSalePricePerBox.toFixed(2)),
      },
      costBreakdown,
      weeklyHistory,
    };
  }
}
