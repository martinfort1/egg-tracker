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
}
