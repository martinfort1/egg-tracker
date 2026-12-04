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
}
