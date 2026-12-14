import { Router, type IRouter } from "express";
import healthRouter from "./health";
import invoiceIqAiRouter from "./invoiceiq-ai";

const router: IRouter = Router();

router.use(healthRouter);
router.use(invoiceIqAiRouter);

export default router;
