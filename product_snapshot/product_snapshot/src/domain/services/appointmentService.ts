import type { AppointmentCreateInput } from '../models/appointment'

export const appointmentService = {
  async createWithInvoiceAndPayment(input: AppointmentCreateInput & { paymentAmount?: number; paymentMethod: string; paymentMobile?: string; paymentReference?: string; lineItems?: { serviceId: number; doctorId: number; quantity?: number; unitPrice?: number }[] }) {
    const payload = {
      patient_id: input.patientId,
      specialty_id: input.specialtyId,
      doctor_id: input.doctorId,
      service_ids: input.serviceIds,
      appointment_date: input.datetime,
      discount: input.discount,
      notes: input.notes,
      payment_amount: input.paymentAmount,
      payment_method: input.paymentMethod,
      payment_mobile: input.paymentMobile,
      payment_reference: input.paymentReference,
      line_items: input.lineItems?.map((li) => ({
        service_id: li.serviceId,
        doctor_id: li.doctorId,
        quantity: li.quantity,
        unit_price: li.unitPrice,
      })),
    }
    return window.api.createAppointmentWithInvoiceAndPayment(payload)
  },

  async create(input: AppointmentCreateInput) {
    const payload = {
      patient_id: input.patientId,
      specialty_id: input.specialtyId,
      doctor_id: input.doctorId,
      service_ids: input.serviceIds,
      appointment_date: input.datetime,
      discount: input.discount,
      notes: input.notes,
    }
    return window.api.createAppointment(payload)
  },

  async update(appointmentId: number, patch: { datetime?: string; specialtyId?: number; doctorId?: number; serviceIds?: number[]; discount?: number; notes?: string }) {
    const payload = {
      appointment_date: patch.datetime,
      specialty_id: patch.specialtyId,
      doctor_id: patch.doctorId,
      service_ids: patch.serviceIds,
      discount: patch.discount,
      notes: patch.notes,
    }
    return window.api.updateAppointment(appointmentId, payload)
  },

  async cancel(appointmentId: number) {
    return window.api.cancelAppointment(appointmentId)
  },
}

