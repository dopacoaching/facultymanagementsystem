import { Schema, model, models, Model, Document, Types } from 'mongoose'

/** TA (travel) and accommodation amounts HR/Admin enter by hand for a faculty on a day.
 *  Only some faculty have these. One document per faculty per day; shown on the Entries report. */
export interface IFacultyAllowance extends Document {
  facultyId: Types.ObjectId
  /** Local midnight of the day. */
  date: Date
  /** Rupees; 0 when not applicable. */
  taAmount: number
  accommodationAmount: number
  note?: string
  updatedByUserId: Types.ObjectId
}

const FacultyAllowanceSchema = new Schema<IFacultyAllowance>(
  {
    facultyId:           { type: Schema.Types.ObjectId, ref: 'Faculty', required: true },
    date:                { type: Date, required: true },
    taAmount:            { type: Number, default: 0, min: 0 },
    accommodationAmount: { type: Number, default: 0, min: 0 },
    note:                { type: String, trim: true, maxlength: 120 },
    updatedByUserId:     { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
)

FacultyAllowanceSchema.index({ facultyId: 1, date: 1 }, { unique: true })
FacultyAllowanceSchema.index({ date: 1 })

export const FacultyAllowance = (models.FacultyAllowance as Model<IFacultyAllowance>) ?? model<IFacultyAllowance>('FacultyAllowance', FacultyAllowanceSchema)
