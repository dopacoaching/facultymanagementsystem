import { Router } from 'express'
import { authenticate, authorize } from '../middleware/auth'
import {
  getAllFaculty, getFacultyById, createFaculty, updateFaculty, deactivateFaculty, getBatches,
} from '../controllers/faculty.controller'
import {
  calcSalary, approveSalary, getAuditLog, getCarryForward, getSalaryReports, getMyHistory,
  getMyHoursSummary, getDashboard, getContract, updateContract, getPayableDays, setPayableDaysCtrl,
  getFacultyHoursBySubject,
} from '../controllers/salary.controller'

const router = Router()

router.use(authenticate)

// Batches (read-only for all authenticated roles)
router.get('/batches', getBatches)

// Faculty
router.get('/faculty', getAllFaculty)
router.get('/faculty/:id', getFacultyById)
router.post('/faculty', authorize('HR_MANAGER', 'ADMIN'), createFaculty)
router.patch('/faculty/:id', authorize('HR_MANAGER', 'ADMIN'), updateFaculty)
router.delete('/faculty/:id', authorize('HR_MANAGER', 'ADMIN'), deactivateFaculty)

// Salary
router.get('/salary', authorize('HR_MANAGER', 'ADMIN', 'FACULTY'), calcSalary)
router.post('/salary/approve', authorize('HR_MANAGER', 'ADMIN'), approveSalary)
router.get('/salary/reports', authorize('HR_MANAGER', 'ADMIN'), getSalaryReports)
router.get('/reports/faculty-hours-by-subject', authorize('HR_MANAGER', 'ADMIN', 'ACADEMICS'), getFacultyHoursBySubject)
router.get('/salary/carry-forward', authorize('HR_MANAGER', 'ADMIN'), getCarryForward)
router.get('/salary/payable-days', authorize('HR_MANAGER', 'ADMIN'), getPayableDays)
router.post('/salary/payable-days', authorize('HR_MANAGER', 'ADMIN'), setPayableDaysCtrl)
// Faculty-only: view own salary history
router.get('/salary/history', authorize('FACULTY'), getMyHistory)
// Faculty-only: monthly hours summary from completed sessions
router.get('/salary/my-hours-summary', authorize('FACULTY'), getMyHoursSummary)

// Audit log — ADMIN only
router.get('/audit-log', authorize('ADMIN'), getAuditLog)

// Dashboard — aggregated view for HR_MANAGER and ADMIN
router.get('/dashboard', authorize('HR_MANAGER', 'ADMIN'), getDashboard)

// Contract (PermanentFacultyContract) — read/update
router.get('/contract/:facultyId', authorize('HR_MANAGER', 'ADMIN'), getContract)
router.patch('/contract/:facultyId', authorize('HR_MANAGER', 'ADMIN'), updateContract)

export default router
