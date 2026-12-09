import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateEggLayingDto } from './dto/create-egg-laying.dto';

export interface SizeBucket {
  Extra: number;
  N1: number;
  N2: number;
  N3: number;
  N4: number;
  totalBoxes: number;
}

const emptyBucket = (): SizeBucket => ({
  Extra: 0,
  N1: 0,
  N2: 0,
  N3: 0,
  N4: 0,
  totalBoxes: 0,
});

const round2 = (n: number) => Math.round(n * 100) / 100;

@Injectable()
export class EggLayingService {
  constructor(private prisma: PrismaService) {}

  private toDateKey(d: Date): string {
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  async create(userId: string, dto: CreateEggLayingDto) {
    const date = dto.date;
    const chickenId = dto.chickenId || null;

    if (chickenId) {
      const lot = await this.prisma.chicken.findFirst({
        where: { id: chickenId, userId },
        select: { id: true, hasArrived: true },
      });
      if (!lot) {
        throw new NotFoundException('Lote de gallinas no encontrado');
      }
      if (lot.hasArrived === false) {
        throw new BadRequestException(
          'No se puede registrar postura de un lote que todavía no llegó a la granja',
        );
      }
    }

    const Extra = Math.max(0, Number(dto.Extra) || 0);
    const N1 = Math.max(0, Number(dto.N1) || 0);
    const N2 = Math.max(0, Number(dto.N2) || 0);
    const N3 = Math.max(0, Number(dto.N3) || 0);
    const N4 = Math.max(0, Number(dto.N4) || 0);
    const brokenEggs = Math.max(0, Math.round(Number(dto.brokenEggs) || 0));
    const lossEggs = Math.max(0, Math.round(Number(dto.lossEggs) || 0));
    const notes = dto.notes?.trim() || null;

    const sizeTotalBoxes = Extra + N1 + N2 + N3 + N4;

    let boxes = Math.max(0, Math.round(Number(dto.boxes) || 0));
    let cartons = Math.max(0, Math.round(Number(dto.cartons) || 0));

    // If sizes were provided and total collected (boxes/cartons) was left at 0, default total collected to classified
    if (sizeTotalBoxes > 0 && boxes === 0 && cartons === 0) {
      const totalCartons = Math.round(sizeTotalBoxes * 12);
      boxes = Math.floor(totalCartons / 12);
      cartons = totalCartons % 12;
    }

    // Auto-calculate loss from difference when both total collected and classified sizes exist
    const rawCollectedEggs = boxes * 360 + cartons * 30;
    const classifiedEggs = Math.round(sizeTotalBoxes * 360);
    let finalLossEggs = lossEggs;
    if (sizeTotalBoxes > 0 && rawCollectedEggs > classifiedEggs) {
      const diffEggs = rawCollectedEggs - classifiedEggs;
      // If user didn't pass explicit lossEggs or wants auto-difference, ensure broken + loss reflects difference
      if (dto.lossEggs === undefined) {
        finalLossEggs = Math.max(0, diffEggs - brokenEggs);
      }
    }

    // Check if entry already exists (prefer explicit id if editing)
    const existingEntry = dto.id
      ? await this.prisma.eggLaying.findFirst({
          where: { id: dto.id, userId },
        })
      : await this.prisma.eggLaying.findFirst({
          where: {
            userId,
            date,
            ...(chickenId ? { chickenId } : {}),
          },
        });

    const chickenInclude = {
      chicken: {
        select: {
          id: true,
          purchaseNumber: true,
          supplier: true,
          amount: true,
        },
      },
    };

    if (existingEntry) {
      return this.prisma.eggLaying.update({
        where: { id: existingEntry.id },
        data: {
          boxes,
          cartons,
          Extra,
          N1,
          N2,
          N3,
          N4,
          brokenEggs,
          lossEggs: finalLossEggs,
          notes,
          chicken: chickenId
            ? { connect: { id: chickenId } }
            : { disconnect: true },
        },
        include: chickenInclude,
      });
    }

    return this.prisma.eggLaying.create({
      data: {
        date,
        boxes,
        cartons,
        Extra,
        N1,
        N2,
        N3,
        N4,
        brokenEggs,
        lossEggs: finalLossEggs,
        notes,
        user: { connect: { id: userId } },
        ...(chickenId ? { chicken: { connect: { id: chickenId } } } : {}),
      },
      include: chickenInclude,
    });
  }

  async findAll(userId: string) {
    return this.prisma.eggLaying.findMany({
      where: { userId },
      include: {
        chicken: {
          select: {
            id: true,
            purchaseNumber: true,
            supplier: true,
            amount: true,
          },
        },
      },
      orderBy: { date: 'desc' },
    });
  }

  async findByMonth(userId: string, year: number, month: number) {
    const monthStr = month.toString().padStart(2, '0');

    return this.prisma.eggLaying.findMany({
      where: {
        userId,
        date: {
          startsWith: `${year}-${monthStr}`,
        },
      },
      include: {
        chicken: {
          select: {
            id: true,
            purchaseNumber: true,
            supplier: true,
            amount: true,
          },
        },
      },
      orderBy: { date: 'desc' },
    });
  }

  async getStockSummary(userId: string, year: number, month: number) {
    const monthStr = month.toString().padStart(2, '0');
    const monthPrefix = `${year}-${monthStr}`;
    const monthStart = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0));
    const monthEnd = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));

    const [eggLayings, eggPurchases, sales] = await Promise.all([
      this.prisma.eggLaying.findMany({
        where: {
          userId,
          date: { startsWith: monthPrefix },
        },
        orderBy: { date: 'desc' },
      }),
      this.prisma.eggPurchase.findMany({
        where: {
          userId,
          date: { gte: monthStart, lte: monthEnd },
        },
        select: {
          date: true,
          Extra: true,
          N1: true,
          N2: true,
          N3: true,
          N4: true,
        },
      }),
      this.prisma.sale.findMany({
        where: {
          userId,
          date: { gte: monthStart, lte: monthEnd },
        },
        select: {
          date: true,
          Extra: true,
          N1: true,
          N2: true,
          N3: true,
          N4: true,
        },
      }),
    ]);

    const produced = emptyBucket();
    const purchased = emptyBucket();
    const sold = emptyBucket();
    let unclassifiedBoxes = 0;
    let totalRawBoxes = 0;

    let brokenEggs = 0;
    let lossEggs = 0;
    let totalRawEggs = 0;

    type DayEntry = {
      date: string;
      produced: SizeBucket;
      purchased: SizeBucket;
      sold: SizeBucket;
      rawBoxes: number;
      unclassifiedBoxes: number;
      rawEggs: number;
      brokenEggs: number;
      lossEggs: number;
    };

    const dailyMap: Record<string, DayEntry> = {};
    const ensureDay = (dateKey: string): DayEntry => {
      if (!dailyMap[dateKey]) {
        dailyMap[dateKey] = {
          date: dateKey,
          produced: emptyBucket(),
          purchased: emptyBucket(),
          sold: emptyBucket(),
          rawBoxes: 0,
          unclassifiedBoxes: 0,
          rawEggs: 0,
          brokenEggs: 0,
          lossEggs: 0,
        };
      }
      return dailyMap[dateKey];
    };

    const addSizes = (
      target: SizeBucket,
      item: { Extra?: number; N1?: number; N2?: number; N3?: number; N4?: number },
    ) => {
      const ex = Number(item.Extra) || 0;
      const n1 = Number(item.N1) || 0;
      const n2 = Number(item.N2) || 0;
      const n3 = Number(item.N3) || 0;
      const n4 = Number(item.N4) || 0;
      const sum = ex + n1 + n2 + n3 + n4;
      target.Extra += ex;
      target.N1 += n1;
      target.N2 += n2;
      target.N3 += n3;
      target.N4 += n4;
      target.totalBoxes += sum;
      return sum;
    };

    for (const el of eggLayings) {
      const dKey = el.date.slice(0, 10);
      const day = ensureDay(dKey);

      const classifiedSum = addSizes(day.produced, el);
      addSizes(produced, el);

      const equivBoxes = (Number(el.boxes) || 0) + (Number(el.cartons) || 0) / 12;
      day.rawBoxes += equivBoxes;
      totalRawBoxes += equivBoxes;

      // Only mark as "unclassified / pending grading" if no size breakdown was entered yet
      if (classifiedSum === 0 && equivBoxes > 0) {
        day.unclassifiedBoxes += equivBoxes;
        unclassifiedBoxes += equivBoxes;
      }

      const rawEggs = (Number(el.boxes) || 0) * 360 + (Number(el.cartons) || 0) * 30;
      const bEggs = Number(el.brokenEggs) || 0;
      const lEggs = Number(el.lossEggs) || 0;

      day.rawEggs += rawEggs;
      day.brokenEggs += bEggs;
      day.lossEggs += lEggs;

      totalRawEggs += rawEggs;
      brokenEggs += bEggs;
      lossEggs += lEggs;
    }

    for (const ep of eggPurchases) {
      const dKey = this.toDateKey(new Date(ep.date));
      const day = ensureDay(dKey);
      addSizes(day.purchased, ep);
      addSizes(purchased, ep);
    }

    for (const s of sales) {
      const dKey = this.toDateKey(new Date(s.date));
      const day = ensureDay(dKey);
      addSizes(day.sold, s);
      addSizes(sold, s);
    }

    const roundBucket = (b: SizeBucket): SizeBucket => ({
      Extra: round2(b.Extra),
      N1: round2(b.N1),
      N2: round2(b.N2),
      N3: round2(b.N3),
      N4: round2(b.N4),
      totalBoxes: round2(b.totalBoxes),
    });

    const netMonth: SizeBucket = roundBucket({
      Extra: produced.Extra + purchased.Extra - sold.Extra,
      N1: produced.N1 + purchased.N1 - sold.N1,
      N2: produced.N2 + purchased.N2 - sold.N2,
      N3: produced.N3 + purchased.N3 - sold.N3,
      N4: produced.N4 + purchased.N4 - sold.N4,
      totalBoxes: produced.totalBoxes + purchased.totalBoxes - sold.totalBoxes,
    });

    const totalWasteEggs = brokenEggs + lossEggs;
    const totalClassifiedEggs = Math.round(produced.totalBoxes * 360);
    const wasteDenom = Math.max(totalRawEggs, totalClassifiedEggs + totalWasteEggs);
    const wastePercent =
      wasteDenom > 0 ? (totalWasteEggs / wasteDenom) * 100 : 0;

    const dailyLog = Object.values(dailyMap)
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((day) => {
        const dayWaste = day.brokenEggs + day.lossEggs;
        const dayClassifiedEggs = Math.round(day.produced.totalBoxes * 360);
        const denom = Math.max(day.rawEggs, dayClassifiedEggs + dayWaste);
        const dayNet: SizeBucket = roundBucket({
          Extra: day.produced.Extra + day.purchased.Extra - day.sold.Extra,
          N1: day.produced.N1 + day.purchased.N1 - day.sold.N1,
          N2: day.produced.N2 + day.purchased.N2 - day.sold.N2,
          N3: day.produced.N3 + day.purchased.N3 - day.sold.N3,
          N4: day.produced.N4 + day.purchased.N4 - day.sold.N4,
          totalBoxes:
            day.produced.totalBoxes + day.purchased.totalBoxes - day.sold.totalBoxes,
        });

        return {
          date: day.date,
          rawBoxes: round2(day.rawBoxes),
          produced: roundBucket(day.produced),
          purchased: roundBucket(day.purchased),
          sold: roundBucket(day.sold),
          netDay: dayNet,
          unclassifiedBoxes: round2(day.unclassifiedBoxes),
          goodEggs: dayClassifiedEggs > 0 ? dayClassifiedEggs : day.rawEggs,
          brokenEggs: day.brokenEggs,
          lossEggs: day.lossEggs,
          totalWasteEggs: dayWaste,
          wastePercent: denom > 0 ? round2((dayWaste / denom) * 100) : 0,
        };
      });

    return {
      month: monthPrefix,
      monthlyBySize: {
        rawBoxes: round2(totalRawBoxes),
        produced: roundBucket(produced),
        purchased: roundBucket(purchased),
        sold: roundBucket(sold),
        netMonth,
        unclassifiedBoxes: round2(unclassifiedBoxes),
      },
      wasteSummary: {
        brokenEggs,
        lossEggs,
        totalWasteEggs,
        totalWasteCartons: round2(totalWasteEggs / 30),
        totalWasteBoxes: round2(totalWasteEggs / 360),
        totalGoodEggs: totalClassifiedEggs > 0 ? totalClassifiedEggs : totalRawEggs,
        wastePercent: round2(wastePercent),
      },
      dailyLog,
    };
  }

  async findOne(id: string, userId: string) {
    const eggLaying = await this.prisma.eggLaying.findFirst({
      where: { id, userId },
      include: {
        chicken: {
          select: {
            id: true,
            purchaseNumber: true,
            supplier: true,
            amount: true,
          },
        },
      },
    });

    if (!eggLaying) {
      throw new NotFoundException('Egg laying record not found');
    }

    return eggLaying;
  }

  async delete(id: string, userId: string) {
    const eggLaying = await this.prisma.eggLaying.findFirst({
      where: { id, userId },
    });

    if (!eggLaying) {
      throw new NotFoundException('Egg laying record not found');
    }

    return this.prisma.eggLaying.delete({
      where: { id },
    });
  }
}
