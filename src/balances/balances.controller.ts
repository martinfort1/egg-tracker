import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { BalancesService } from './balances.service';
import { JwtGuard } from '../auth/guards/jwt.guard';
import { GetUser } from '../auth/decorators/get-user.decorator';

@Controller('balances')
export class BalancesController {
  constructor(private balancesService: BalancesService) {}

  @Get()
  @UseGuards(JwtGuard)
  getBalance(
    @GetUser('id') userId: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.balancesService.getBalance(userId, { startDate, endDate });
  }

  @Get('egg-unit-cost')
  @UseGuards(JwtGuard)
  getWeeklyEggUnitCost(
    @GetUser('id') userId: string,
    @Query('weekStart') weekStart?: string,
    @Query('weeks') weeks?: string,
  ) {
    const parsedWeeks = weeks ? Math.min(12, Math.max(1, parseInt(weeks, 10) || 1)) : 1;
    return this.balancesService.getWeeklyEggUnitCost(userId, weekStart, parsedWeeks);
  }
}
