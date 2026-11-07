import { Router, type IRouter } from "express";
import accountRouter from "./account";
import adminRouter from "./admin";
import contentRouter from "./content";
import healthRouter from "./health";
import placesRouter from "./places";
import storageRouter from "./storage";

const router: IRouter = Router();

router.use(healthRouter);
router.use(accountRouter);
router.use(contentRouter);
router.use(placesRouter);
router.use(adminRouter);
router.use(storageRouter);

export default router;
