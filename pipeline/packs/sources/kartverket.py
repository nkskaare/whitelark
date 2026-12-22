"""Norway: Kartverket."""

from .base import Heights

HEIGHTS = Heights(
    25833,
    "https://hoydedata.no/arcgis/rest/services/NHM_DTM_25833/ImageServer/exportImage?f=image&format=bsq"
    "&pixelType=F32&noData=-9999&interpolation=RSP_BilinearInterpolation&bboxSR=25833&imageSR=25833"
    "&bbox={0},{1},{2},{3}&size={size},{size}",
    "Rock drawn from NHM DTM 1 m © Kartverket",
    "CC BY 4.0",
)
